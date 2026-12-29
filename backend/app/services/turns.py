import hashlib
import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import conflict, invalid, not_found
from app.db.models import Group, Nudge, Profile, Round, Submission, Turn
from app.domain import text as text_rules
from app.domain.enums import Content, Role, RoundStatus, TurnStatus, output_of
from app.domain.nudge import available_at
from app.services import rounds, storage
from app.services.access import lock_group, require_member

TEXT_LIMIT = {Role.HINT: 80, Role.DESCRIBE: 80, Role.GUESS: 40}


async def _own_turn(
    db: AsyncSession, user_id: uuid.UUID, turn_id: uuid.UUID, *, lock: bool = False
) -> tuple[Group | None, Round, Turn]:
    row = (
        await db.execute(select(Turn.user_id, Round.group_id).join(Round).where(Turn.id == turn_id))
    ).one_or_none()
    if row is None or row.user_id != user_id:
        raise not_found()
    group = await lock_group(db, row.group_id) if lock else None
    await require_member(db, row.group_id, user_id)
    # 잠금을 얻은 뒤의 상태로 다시 읽는다.
    turn = await db.get_one(Turn, turn_id, populate_existing=True)
    round_ = await db.get_one(Round, turn.round_id, populate_existing=True)
    return group, round_, turn


async def get_input(
    db: AsyncSession, user_id: uuid.UUID, turn_id: uuid.UUID
) -> tuple[Turn, str | None]:
    """활성 차례의 입력. 글이면 본문을, 그림이면 None을 돌려준다(그림은 이미지 API로 받는다)."""
    _, round_, turn = await _own_turn(db, user_id, turn_id)
    if turn.status != TurnStatus.ACTIVE:
        raise conflict("TURN_NOT_ACTIVE", "지금은 참여할 수 있는 차례가 아니에요.")
    if turn.input_kind == Content.PROMPT:
        return turn, round_.prompt_text
    return turn, (await db.get_one(Submission, turn.input_turn_id)).body


async def submit(
    db: AsyncSession,
    user_id: uuid.UUID,
    turn_id: uuid.UUID,
    content: str | bytes,
    idempotency_key: str,
    now: datetime,
) -> Round:
    is_drawing = isinstance(content, bytes)
    if not is_drawing:
        content = " ".join(content.split())
    digest = hashlib.sha256(content if is_drawing else content.encode()).hexdigest()

    group, round_, turn = await _own_turn(db, user_id, turn_id, lock=True)
    previous = await db.get(Submission, turn_id)
    if previous:
        if previous.idempotency_key != idempotency_key:
            raise conflict("ALREADY_SUBMITTED", "이미 제출한 차례예요.")
        if previous.content_hash != digest:
            raise conflict("IDEMPOTENCY_CONFLICT", "같은 요청 키로 다른 내용을 보냈어요.")
        return round_
    if turn.status != TurnStatus.ACTIVE or round_.status != RoundStatus.IN_PROGRESS:
        raise conflict("TURN_NOT_ACTIVE", "지금은 참여할 수 있는 차례가 아니에요.")
    if is_drawing != (output_of(turn.role) is Content.DRAWING):
        raise conflict("ROLE_MISMATCH", "역할이 바뀌었어요. 화면을 새로 고쳐 주세요.")

    submission = Submission(
        turn_id=turn_id, content_hash=digest, idempotency_key=idempotency_key, created_at=now
    )
    if is_drawing:
        submission.kind = Content.DRAWING
        submission.image_key = f"{round_.id}/{turn_id}.png"
        storage.save(get_settings().storage_dir, submission.image_key, content)
    else:
        limit = TEXT_LIMIT[turn.role]
        if not 1 <= len(content) <= limit:
            raise invalid(f"1~{limit}자로 적어 주세요.")
        # 제시어를 본 사람에게만 검사한다. 다른 사람에게 하면 정답 여부가 새어 나간다.
        if turn.input_kind == Content.PROMPT and text_rules.reveals(content, round_.prompt_text):
            raise invalid("제시어를 그대로 쓰면 안 돼요.", "HINT_REVEALS_PROMPT")
        submission.kind, submission.body = Content.TEXT, content
    db.add(submission)
    turn.status, turn.submitted_at = TurnStatus.SUBMITTED, now
    await db.flush()

    if turn.role == Role.GUESS:
        correct = text_rules.is_correct(content, round_.prompt_text, round_.aliases)
        await rounds.complete(db, group, round_, correct, now)
    else:
        await rounds.activate_next(db, round_, now)
    return round_


async def nudge(
    db: AsyncSession, sender_id: uuid.UUID, group_id: uuid.UUID, now: datetime
) -> datetime:
    """현재 차례인 사람을 툭! 찌른다. 다음에 다시 찌를 수 있는 시각을 돌려준다."""
    await require_member(db, group_id, sender_id)
    await lock_group(db, group_id)
    await require_member(db, group_id, sender_id)
    turn = await active_turn(db, group_id)
    if turn is None:
        raise conflict("NO_ACTIVE_TURN", "지금은 찌를 사람이 없어요.")
    if turn.user_id == sender_id:
        raise conflict("CANNOT_NUDGE_SELF", "지금은 내 차례예요!")
    if now < await nudge_available_at(db, sender_id, turn):
        raise conflict("NUDGE_TOO_SOON", "조금 더 기다렸다가 찔러 주세요.")
    nudge_id = uuid.uuid4()
    db.add(Nudge(id=nudge_id, turn_id=turn.id, sender_id=sender_id, created_at=now))
    sender = await db.get_one(Profile, sender_id)
    rounds.notify(
        db,
        f"nudge:{nudge_id}",
        "NUDGE",
        turn.user_id,
        f"툭! {sender.nickname}님이 기다리고 있어. 네 차례야!",
        now,
        group_id=str(group_id),
        turn_id=str(turn.id),  # 발송 직전에 아직 이 차례인지 확인하는 용도
    )
    return available_at(turn.activated_at, now)


async def active_turn(db: AsyncSession, group_id: uuid.UUID) -> Turn | None:
    return await db.scalar(
        select(Turn)
        .join(Round)
        .where(
            Round.group_id == group_id,
            Round.status == RoundStatus.IN_PROGRESS,
            Turn.status == TurnStatus.ACTIVE,
        )
    )


async def nudge_available_at(db: AsyncSession, sender_id: uuid.UUID, turn: Turn) -> datetime:
    last = await db.scalar(
        select(Nudge.created_at)
        .where(Nudge.turn_id == turn.id, Nudge.sender_id == sender_id)
        .order_by(Nudge.created_at.desc())
        .limit(1)
    )
    return available_at(turn.activated_at, last)
