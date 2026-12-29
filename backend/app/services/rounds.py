import random
import uuid
from datetime import datetime

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Group, Outbox, Prompt, Round, Submission, Turn
from app.domain.enums import Content, RoundStatus, TurnStatus
from app.domain.relay import MIN_MEMBERS, assign_order, plan_roles, replan_roles
from app.domain.schedule import next_opening
from app.services.access import active_member_ids, lock_group, member_count


async def current_round(db: AsyncSession, group_id: uuid.UUID) -> Round | None:
    return await db.scalar(
        select(Round).where(Round.group_id == group_id, Round.status == RoundStatus.IN_PROGRESS)
    )


async def turns_of(db: AsyncSession, round_id: uuid.UUID) -> list[Turn]:
    return list(
        await db.scalars(select(Turn).where(Turn.round_id == round_id).order_by(Turn.position))
    )


def notify(
    db: AsyncSession, key: str, kind: str, to: uuid.UUID, body: str, now: datetime, **data: str
) -> None:
    # 본문에 제시어나 답을 넣지 않는다.
    db.add(
        Outbox(
            event_key=key,
            kind=kind,
            recipient_id=to,
            payload={"body": body, **data},
            created_at=now,
        )
    )


async def _people_who_know(db: AsyncSession, prompt_seq: int, users: list[uuid.UUID]) -> set:
    """다른 라운드에서 이 제시어를 직접 봤거나 결과가 공개된 사람."""
    rows = await db.scalars(
        select(Turn.user_id)
        .join(Round, Round.id == Turn.round_id)
        .where(
            Turn.user_id.in_(users),
            Round.prompt_seq == prompt_seq,
            or_(Turn.input_kind == Content.PROMPT, Round.status == RoundStatus.COMPLETED),
        )
    )
    return set(rows)


async def open_round_if_due(
    db: AsyncSession, group_id: uuid.UUID, now: datetime, rng: random.Random
) -> Round | None:
    group = await lock_group(db, group_id)
    if group.next_open_at is None or group.next_open_at > now:
        return None
    members = await active_member_ids(db, group_id)
    if len(members) < MIN_MEMBERS or await current_round(db, group_id):
        return None
    prompt = await db.scalar(select(Prompt).where(Prompt.seq == group.next_prompt_seq))
    if prompt is None:  # 아직 배포되지 않음. 예약을 남겨 두면 배포 직후 열린다.
        return None

    order = assign_order(members, await _people_who_know(db, prompt.seq, members), rng)
    roles = plan_roles(len(order), Content.PROMPT)
    round_ = Round(
        id=uuid.uuid4(),
        group_id=group_id,
        prompt_seq=prompt.seq,
        prompt_text=prompt.text,
        aliases=prompt.aliases,
        status=RoundStatus.IN_PROGRESS,
        opened_at=now,
    )
    db.add(round_)
    await db.flush()
    db.add_all(
        Turn(round_id=round_.id, user_id=user, position=i, role=role, status=TurnStatus.WAITING)
        for i, (user, role) in enumerate(zip(order, roles, strict=True), start=1)
    )
    group.next_open_at = None
    await db.flush()
    await activate_next(db, round_, now)
    return round_


async def activate_next(db: AsyncSession, round_: Round, now: datetime) -> None:
    turns = await turns_of(db, round_.id)
    turn = next(t for t in turns if t.status == TurnStatus.WAITING)
    source = next((t for t in reversed(turns) if t.status == TurnStatus.SUBMITTED), None)
    if source is None:
        turn.input_kind = Content.PROMPT
    else:
        submission = await db.get_one(Submission, source.id)
        turn.input_kind, turn.input_turn_id = submission.kind, source.id
    turn.status, turn.activated_at = TurnStatus.ACTIVE, now
    notify(
        db,
        f"turn:{turn.id}",
        "YOUR_TURN",
        turn.user_id,
        "지금 네 차례야! 친구에게 재미를 툭!",
        now,
        group_id=str(round_.group_id),
    )
    await db.flush()


async def schedule_next(db: AsyncSession, group: Group, now: datetime) -> None:
    enough = await member_count(db, group.id) >= MIN_MEMBERS
    group.next_open_at = next_opening(now) if enough else None


async def complete(
    db: AsyncSession, group: Group, round_: Round, correct: bool, now: datetime
) -> None:
    round_.status, round_.closed_at = RoundStatus.COMPLETED, now
    round_.guessed_correctly = correct
    group.next_prompt_seq = round_.prompt_seq + 1
    await schedule_next(db, group, now)
    for user_id in await active_member_ids(db, group.id):
        notify(
            db,
            f"done:{round_.id}:{user_id}",
            "ROUND_COMPLETED",
            user_id,
            "릴레이가 완성됐어! 어떻게 바뀌었을까?",
            now,
            group_id=str(group.id),
        )


async def drop_participant(
    db: AsyncSession, group: Group, user_id: uuid.UUID, now: datetime
) -> None:
    """그룹을 나간 사람의 남은 차례를 없애고 릴레이를 이어 붙인다."""
    round_ = await current_round(db, group.id)
    if round_ is None:
        return
    turns = await turns_of(db, round_.id)
    mine = next((t for t in turns if t.user_id == user_id), None)
    if mine is None or mine.status not in (TurnStatus.WAITING, TurnStatus.ACTIVE):
        return
    mine.status = TurnStatus.REMOVED
    await db.flush()

    active = next((t for t in turns if t.status == TurnStatus.ACTIVE), None)
    waiting = [t for t in turns if t.status == TurnStatus.WAITING]
    source = next((t for t in reversed(turns) if t.status == TurnStatus.SUBMITTED), None)
    given = (await db.get_one(Submission, source.id)).kind if source else Content.PROMPT
    plan = replan_roles(len(waiting), given, active.role if active else None)
    if plan is None:
        # 추측할 그림을 만들 수 없다. 같은 제시어로 다음 날 다시 시작한다.
        round_.status, round_.closed_at = RoundStatus.CANCELLED, now
        for t in (active, *waiting):
            if t:
                t.status = TurnStatus.REMOVED
        await schedule_next(db, group, now)
        return
    active_role, roles = plan
    if active:
        active.role = active_role
    for turn, role in zip(waiting, roles, strict=True):
        turn.role = role
    await db.flush()
    if active is None:
        await activate_next(db, round_, now)
