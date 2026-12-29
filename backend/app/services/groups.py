import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import DomainError, conflict, invalid
from app.db.models import Group, GroupMember, Profile
from app.domain import join_code
from app.domain.relay import MAX_MEMBERS
from app.domain.schedule import common_prompt_seq
from app.services import rounds
from app.services.access import active_member_ids, lock_group, member_count, require_member


def starting_prompt_seq(created_at: datetime) -> int:
    """새 그룹이 몇 번 제시어부터 시작하는가.

    그룹을 만든 한국 날짜의 공통 번호에서 시작하고, 그 뒤로는 그룹의 속도로 진행한다.
    """
    return common_prompt_seq(created_at, get_settings().first_prompt_date)


async def save_profile(db: AsyncSession, user_id: uuid.UUID, nickname: str) -> None:
    await db.execute(
        insert(Profile)
        .values(id=user_id, nickname=nickname)
        .on_conflict_do_update(index_elements=[Profile.id], set_={"nickname": nickname})
    )


async def _require_profile(db: AsyncSession, user_id: uuid.UUID) -> None:
    if await db.get(Profile, user_id) is None:
        raise conflict("PROFILE_REQUIRED", "먼저 닉네임을 정해 주세요.")


async def _unused_code(db: AsyncSession) -> str:
    while True:
        code = join_code.generate()
        if await db.scalar(select(Group.id).where(Group.join_code == code)) is None:
            return code


async def create(db: AsyncSession, user_id: uuid.UUID, name: str, now: datetime) -> Group:
    await _require_profile(db, user_id)
    group = Group(
        id=uuid.uuid4(),
        name=name,
        owner_id=user_id,
        join_code=await _unused_code(db),
        next_prompt_seq=starting_prompt_seq(now),
        created_at=now,
    )
    db.add(group)
    await db.flush()
    db.add(GroupMember(group_id=group.id, user_id=user_id, joined_at=now))
    await db.flush()
    return group


async def join(db: AsyncSession, user_id: uuid.UUID, code: str, now: datetime) -> Group:
    """코드로 가입한다. 이미 멤버면 그대로 성공한다. 진행 중인 라운드에는 다음 회차부터 참여한다."""
    await _require_profile(db, user_id)
    found = await db.scalar(select(Group.id).where(Group.join_code == join_code.canonical(code)))
    if found is None:
        raise DomainError(404, "INVALID_JOIN_CODE", "코드를 다시 확인해 주세요.")
    group = await lock_group(db, found)
    member = await db.get(GroupMember, (group.id, user_id), populate_existing=True)
    if member and member.left_at is None:
        return group
    if await member_count(db, group.id) >= MAX_MEMBERS:
        raise conflict("GROUP_FULL", "그룹 정원이 가득 찼어요.")
    if member:
        member.left_at, member.joined_at = None, now
    else:
        db.add(GroupMember(group_id=group.id, user_id=user_id, joined_at=now))
    await db.flush()
    if group.next_open_at is None and await rounds.current_round(db, group.id) is None:
        await rounds.schedule_next(db, group, now)
    return group


async def rotate_code(db: AsyncSession, user_id: uuid.UUID, group_id: uuid.UUID) -> Group:
    group = await lock_group(db, group_id)
    await _require_owner(db, group, user_id)
    group.join_code = await _unused_code(db)
    return group


async def _require_owner(db: AsyncSession, group: Group, user_id: uuid.UUID) -> None:
    await require_member(db, group.id, user_id)
    if group.owner_id != user_id:
        raise DomainError(403, "ACTION_FORBIDDEN", "방장만 할 수 있어요.")


async def remove_member(
    db: AsyncSession, actor: uuid.UUID, group_id: uuid.UUID, target: uuid.UUID, now: datetime
) -> None:
    """스스로 나가거나(actor == target) 방장이 내보낸다."""
    group = await lock_group(db, group_id)
    if actor == target:
        await require_member(db, group_id, actor)
    else:
        await _require_owner(db, group, actor)
    member = await require_member(db, group_id, target)
    member.left_at = now
    await db.flush()
    remaining = await active_member_ids(db, group_id)
    if group.owner_id == target and remaining:
        group.owner_id = remaining[0]
    await rounds.drop_participant(db, group, target, now)
    if len(remaining) < 2:
        group.next_open_at = None


def clean_name(value: str, limit: int, label: str) -> str:
    value = " ".join(value.split())
    if not 1 <= len(value) <= limit:
        raise invalid(f"{label}은 1~{limit}자로 적어 주세요.")
    return value
