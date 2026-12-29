"""누가 무엇을 볼 수 있는가. 위젯, 결과, 그림 권한을 한곳에서 정한다."""

import uuid
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import conflict, not_found
from app.db.models import Group, GroupMember, Profile, Round, Submission, Turn
from app.domain.enums import Content, RoundStatus, TurnStatus
from app.services import rounds
from app.services import turns as turn_service
from app.services.access import require_member


class WidgetState(StrEnum):
    PROMPT = "PROMPT"  # 내가 첫 번째이고 아직 안 했다: 제시어
    MY_TURN = "MY_TURN"  # 내 차례: 앞 사람의 그림이나 글
    LATEST_DRAWING = "LATEST_DRAWING"  # 내 차례가 아니다: 가장 최근 그림을 흐리게
    WAITING = "WAITING"  # 진행 중이지만 보여줄 그림이 없다
    COMPLETED = "COMPLETED"  # 완성됨, 다음 제시어 대기: 마지막 그림
    IDLE = "IDLE"  # 아직 한 번도 완성한 적이 없다


@dataclass
class Widget:
    state: WidgetState
    group_id: uuid.UUID
    group_name: str
    text: str | None = None
    drawing_turn_id: uuid.UUID | None = None
    drawing_by: str | None = None
    blurred: bool = False
    active_nickname: str | None = None
    nudge_available_at: datetime | None = None  # 위젯의 툭! 버튼을 누를 수 있는 시각
    next_open_at: datetime | None = None


async def _latest_drawing(db: AsyncSession, round_id: uuid.UUID) -> Turn | None:
    return await db.scalar(
        select(Turn)
        .join(Submission, Submission.turn_id == Turn.id)
        .where(Turn.round_id == round_id, Submission.kind == Content.DRAWING)
        .order_by(Turn.position.desc())
        .limit(1)
    )


async def _nickname(db: AsyncSession, user_id: uuid.UUID) -> str:
    return (await db.get_one(Profile, user_id)).nickname


async def widget(db: AsyncSession, user_id: uuid.UUID, group_id: uuid.UUID) -> Widget:
    await require_member(db, group_id, user_id)
    group = await db.get_one(Group, group_id)
    view = Widget(WidgetState.IDLE, group.id, group.name, next_open_at=group.next_open_at)

    round_ = await rounds.current_round(db, group_id)
    if round_ is None:
        last = await db.scalar(
            select(Round)
            .where(Round.group_id == group_id, Round.status == RoundStatus.COMPLETED)
            .order_by(Round.closed_at.desc())
            .limit(1)
        )
        if last and await _can_see_result(db, last, user_id):
            view.state = WidgetState.COMPLETED
            await _attach(db, view, await _latest_drawing(db, last.id))
        return view

    turns = await rounds.turns_of(db, round_.id)
    active = next(t for t in turns if t.status == TurnStatus.ACTIVE)
    mine = next((t for t in turns if t.user_id == user_id), None)
    view.active_nickname = await _nickname(db, active.user_id)
    if active is mine:
        if active.input_kind == Content.PROMPT:
            view.state, view.text = WidgetState.PROMPT, round_.prompt_text
            return view
        view.state = WidgetState.MY_TURN
        if active.input_kind == Content.TEXT:
            view.text = (await db.get_one(Submission, active.input_turn_id)).body
        else:
            await _attach(db, view, await db.get_one(Turn, active.input_turn_id))
        return view

    drawing = await _latest_drawing(db, round_.id)
    view.blurred = drawing is not None
    view.nudge_available_at = await turn_service.nudge_available_at(db, user_id, active)
    view.state = WidgetState.LATEST_DRAWING if drawing else WidgetState.WAITING
    await _attach(db, view, drawing)
    return view


async def _attach(db: AsyncSession, view: Widget, turn: Turn | None) -> None:
    if turn:
        view.drawing_turn_id, view.drawing_by = turn.id, await _nickname(db, turn.user_id)


async def _can_see_result(db: AsyncSession, round_: Round, user_id: uuid.UUID) -> bool:
    """완성 전에 들어온 멤버이거나 직접 참여한 멤버."""
    member = await db.get(GroupMember, (round_.group_id, user_id))
    if member is None or member.left_at is not None or round_.closed_at is None:
        return False
    if member.joined_at <= round_.closed_at:
        return True
    return (
        await db.scalar(select(Turn.id).where(Turn.round_id == round_.id, Turn.user_id == user_id))
        is not None
    )


async def history(db: AsyncSession, user_id: uuid.UUID, group_id: uuid.UUID) -> list[Round]:
    member = await require_member(db, group_id, user_id)
    took_part = select(Turn.round_id).where(Turn.user_id == user_id)
    return list(
        await db.scalars(
            select(Round)
            .where(
                Round.group_id == group_id,
                Round.status == RoundStatus.COMPLETED,
                or_(Round.closed_at >= member.joined_at, Round.id.in_(took_part)),
            )
            .order_by(Round.prompt_seq.desc())
        )
    )


async def result(
    db: AsyncSession, user_id: uuid.UUID, round_id: uuid.UUID
) -> tuple[Round, list[tuple[Turn, Submission, str]]]:
    round_ = await db.get(Round, round_id)
    if round_ is None:
        raise not_found()
    await require_member(db, round_.group_id, user_id)
    if round_.status != RoundStatus.COMPLETED:
        raise conflict("ROUND_NOT_FINISHED", "아직 릴레이가 끝나지 않았어요.")
    if not await _can_see_result(db, round_, user_id):
        raise not_found()
    rows = await db.execute(
        select(Turn, Submission, Profile.nickname)
        .join(Submission, Submission.turn_id == Turn.id)
        .join(Profile, Profile.id == Turn.user_id)
        .where(Turn.round_id == round_id)
        .order_by(Turn.position)
    )
    return round_, [tuple(row) for row in rows]


async def drawing_key(db: AsyncSession, user_id: uuid.UUID, turn_id: uuid.UUID) -> str:
    """그림을 볼 권한을 확인하고 저장소 키를 돌려준다."""
    submission = await db.get(Submission, turn_id)
    if submission is None or submission.image_key is None:
        raise not_found()
    turn = await db.get_one(Turn, turn_id)
    round_ = await db.get_one(Round, turn.round_id)
    await require_member(db, round_.group_id, user_id)
    if turn.user_id == user_id:
        return submission.image_key
    if round_.status == RoundStatus.COMPLETED:
        allowed = await _can_see_result(db, round_, user_id)
    elif round_.status == RoundStatus.IN_PROGRESS:
        mine = await db.scalar(
            select(Turn).where(Turn.round_id == round_.id, Turn.user_id == user_id)
        )
        allowed = (
            mine is not None and mine.status == TurnStatus.ACTIVE and mine.input_turn_id == turn_id
        )
    else:
        allowed = False
    if not allowed:
        raise not_found()
    return submission.image_key


async def blurred_drawing_key(db: AsyncSession, user_id: uuid.UUID, turn_id: uuid.UUID) -> str:
    """진행 중인 라운드의 최신 그림. 그룹 멤버면 누구나 흐린 버전만 볼 수 있다."""
    submission, turn = await db.get(Submission, turn_id), await db.get(Turn, turn_id)
    if submission is None or turn is None or submission.image_key is None:
        raise not_found()
    round_ = await db.get_one(Round, turn.round_id)
    await require_member(db, round_.group_id, user_id)
    latest = await _latest_drawing(db, round_.id)
    if round_.status != RoundStatus.IN_PROGRESS or latest is None or latest.id != turn_id:
        raise not_found()
    return submission.image_key
