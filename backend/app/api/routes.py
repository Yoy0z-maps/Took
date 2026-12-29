import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Header, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.api import schemas as s
from app.core.config import get_settings
from app.core.errors import not_found
from app.core.security import CurrentUser
from app.db.models import Group, GroupMember, Profile, Round
from app.db.session import Db
from app.domain.enums import TurnStatus
from app.services import groups, rounds, storage, turns, viewing
from app.services.access import require_member

router = APIRouter(prefix="/api/v1")
IdempotencyKey = Annotated[str, Header(min_length=8, max_length=64)]


def _now() -> datetime:
    return datetime.now(UTC)


def _drawing_url(turn_id: uuid.UUID | None, blurred: bool = False) -> str | None:
    suffix = "/blurred" if blurred else ""
    return f"/api/v1/drawings/{turn_id}{suffix}" if turn_id else None


async def _group_out(db: AsyncSession, group: Group) -> s.GroupOut:
    members = await db.execute(
        select(GroupMember.user_id, Profile.nickname)
        .join(Profile, Profile.id == GroupMember.user_id)
        .where(GroupMember.group_id == group.id, GroupMember.left_at.is_(None))
        .order_by(GroupMember.joined_at)
    )
    return s.GroupOut(
        id=group.id,
        name=group.name,
        owner_id=group.owner_id,
        join_code=group.join_code,
        current_prompt_seq=group.next_prompt_seq,
        next_open_at=group.next_open_at,
        members=[s.MemberOut(user_id=u, nickname=n) for u, n in members],
    )


@router.get("/me")
async def get_me(db: Db, user: CurrentUser) -> s.MemberOut:
    profile = await db.get(Profile, user)
    if profile is None:
        raise not_found()
    return s.MemberOut(user_id=user, nickname=profile.nickname)


@router.put("/me")
async def put_me(body: s.ProfileIn, db: Db, user: CurrentUser) -> s.MemberOut:
    nickname = groups.clean_name(body.nickname, 20, "닉네임")
    async with db.begin():
        await groups.save_profile(db, user, nickname)
    return s.MemberOut(user_id=user, nickname=nickname)


@router.get("/groups")
async def list_groups(db: Db, user: CurrentUser) -> list[s.GroupOut]:
    rows = await db.scalars(
        select(Group)
        .join(GroupMember)
        .where(GroupMember.user_id == user, GroupMember.left_at.is_(None))
        .order_by(GroupMember.joined_at)
    )
    return [await _group_out(db, g) for g in rows.all()]


@router.post("/groups", status_code=201)
async def create_group(body: s.GroupIn, db: Db, user: CurrentUser) -> s.GroupOut:
    name = groups.clean_name(body.name, 30, "그룹 이름")
    async with db.begin():
        return await _group_out(db, await groups.create(db, user, name, _now()))


@router.post("/groups/join")
async def join_group(body: s.JoinIn, db: Db, user: CurrentUser) -> s.GroupOut:
    async with db.begin():
        return await _group_out(db, await groups.join(db, user, body.code, _now()))


@router.get("/groups/{group_id}")
async def get_group(group_id: uuid.UUID, db: Db, user: CurrentUser) -> s.GroupOut:
    await require_member(db, group_id, user)
    return await _group_out(db, await db.get_one(Group, group_id))


@router.post("/groups/{group_id}/join-code")
async def rotate_join_code(group_id: uuid.UUID, db: Db, user: CurrentUser) -> s.GroupOut:
    async with db.begin():
        return await _group_out(db, await groups.rotate_code(db, user, group_id))


@router.delete("/groups/{group_id}/members/{member_id}", status_code=204)
async def remove_member(
    group_id: uuid.UUID, member_id: uuid.UUID, db: Db, user: CurrentUser
) -> None:
    """본인 ID면 탈퇴, 다른 멤버의 ID면 방장의 내보내기."""
    async with db.begin():
        await groups.remove_member(db, user, group_id, member_id, _now())


@router.get("/groups/{group_id}/rounds/current")
async def get_current_round(
    group_id: uuid.UUID, db: Db, user: CurrentUser
) -> s.CurrentRoundOut | None:
    await require_member(db, group_id, user)
    round_ = await rounds.current_round(db, group_id)
    if round_ is None:
        return None
    steps, mine, active = [], None, None
    for turn in await rounds.turns_of(db, round_.id):
        if turn.status == TurnStatus.REMOVED:
            continue
        nickname = (await db.get_one(Profile, turn.user_id)).nickname
        steps.append(
            s.StepOut(
                position=len(steps) + 1,
                user_id=turn.user_id,
                nickname=nickname,
                status=turn.status,
            )
        )
        if turn.status == TurnStatus.ACTIVE:
            active = turn
        if turn.user_id == user:
            mine = s.MyTurnOut(turn_id=turn.id, role=turn.role, status=turn.status)
    can_nudge = active is not None and active.user_id != user
    return s.CurrentRoundOut(
        round_id=round_.id,
        prompt_seq=round_.prompt_seq,
        opened_at=round_.opened_at,
        steps=steps,
        my_turn=mine,
        nudge_available_at=await turns.nudge_available_at(db, user, active) if can_nudge else None,
    )


@router.post("/groups/{group_id}/nudge")
async def nudge(group_id: uuid.UUID, db: Db, user: CurrentUser) -> s.NudgeOut:
    """툭! 지금 차례인 사람에게 푸시를 보낸다."""
    async with db.begin():
        return s.NudgeOut(next_available_at=await turns.nudge(db, user, group_id, _now()))


@router.get("/groups/{group_id}/widget")
async def get_widget(group_id: uuid.UUID, db: Db, user: CurrentUser) -> s.WidgetOut:
    w = await viewing.widget(db, user, group_id)
    return s.WidgetOut(
        state=w.state,
        group_id=w.group_id,
        group_name=w.group_name,
        text=w.text,
        drawing_url=_drawing_url(w.drawing_turn_id, w.blurred),
        blurred=w.blurred,
        drawing_by=w.drawing_by,
        active_nickname=w.active_nickname,
        nudge_available_at=w.nudge_available_at,
        next_open_at=w.next_open_at,
    )


def _summary(r: Round) -> dict:
    return {
        "round_id": r.id,
        "prompt_seq": r.prompt_seq,
        "prompt": r.prompt_text,
        "guessed_correctly": r.guessed_correctly,
        "closed_at": r.closed_at,
    }


@router.get("/groups/{group_id}/rounds")
async def list_rounds(group_id: uuid.UUID, db: Db, user: CurrentUser) -> list[s.RoundSummaryOut]:
    return [s.RoundSummaryOut(**_summary(r)) for r in await viewing.history(db, user, group_id)]


@router.get("/rounds/{round_id}/result")
async def get_result(round_id: uuid.UUID, db: Db, user: CurrentUser) -> s.ResultOut:
    round_, steps = await viewing.result(db, user, round_id)
    return s.ResultOut(
        **_summary(round_),
        steps=[
            s.ResultStepOut(
                nickname=nickname,
                role=turn.role,
                text=sub.body,
                drawing_url=_drawing_url(turn.id) if sub.image_key else None,
            )
            for turn, sub, nickname in steps
        ],
    )


@router.get("/turns/{turn_id}/input")
async def get_turn_input(turn_id: uuid.UUID, db: Db, user: CurrentUser) -> s.TurnInputOut:
    turn, body = await turns.get_input(db, user, turn_id)
    return s.TurnInputOut(
        role=turn.role,
        kind=turn.input_kind,
        text=body,
        drawing_url=_drawing_url(turn.input_turn_id) if body is None else None,
    )


@router.post("/turns/{turn_id}/text")
async def submit_text(
    turn_id: uuid.UUID, body: s.TextIn, db: Db, user: CurrentUser, idempotency_key: IdempotencyKey
) -> s.SubmitOut:
    async with db.begin():
        r = await turns.submit(db, user, turn_id, body.text, idempotency_key, _now())
    return s.SubmitOut(round_id=r.id, round_status=r.status)


@router.post("/turns/{turn_id}/drawing")
async def submit_drawing(
    turn_id: uuid.UUID, file: UploadFile, db: Db, user: CurrentUser, idempotency_key: IdempotencyKey
) -> s.SubmitOut:
    raw = await file.read(storage.MAX_BYTES + 1)
    image = await run_in_threadpool(storage.clean_drawing, raw)
    async with db.begin():
        r = await turns.submit(db, user, turn_id, image, idempotency_key, _now())
    return s.SubmitOut(round_id=r.id, round_status=r.status)


@router.get("/drawings/{turn_id}", response_class=Response)
async def get_drawing(turn_id: uuid.UUID, db: Db, user: CurrentUser) -> Response:
    key = await viewing.drawing_key(db, user, turn_id)
    data = await run_in_threadpool(storage.load, get_settings().storage_dir, key)
    return Response(data, media_type="image/png", headers={"Cache-Control": "private, no-store"})


@router.get("/drawings/{turn_id}/blurred", response_class=Response)
async def get_blurred_drawing(turn_id: uuid.UUID, db: Db, user: CurrentUser) -> Response:
    key = await viewing.blurred_drawing_key(db, user, turn_id)
    data = await run_in_threadpool(storage.load, get_settings().storage_dir, key)
    data = await run_in_threadpool(storage.blurred, data)
    return Response(data, media_type="image/png", headers={"Cache-Control": "private, no-store"})
