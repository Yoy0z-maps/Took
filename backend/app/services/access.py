import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import not_found
from app.db.models import Group, GroupMember


async def lock_group(db: AsyncSession, group_id: uuid.UUID) -> Group:
    """그룹 상태를 바꾸는 모든 작업은 이 잠금 하나로 줄을 세운다."""
    group = await db.scalar(
        select(Group)
        .where(Group.id == group_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if group is None:
        raise not_found()
    return group


async def require_member(db: AsyncSession, group_id: uuid.UUID, user_id: uuid.UUID) -> GroupMember:
    member = await db.get(GroupMember, (group_id, user_id), populate_existing=True)
    if member is None or member.left_at is not None:
        raise not_found()
    return member


async def active_member_ids(db: AsyncSession, group_id: uuid.UUID) -> list[uuid.UUID]:
    rows = await db.scalars(
        select(GroupMember.user_id)
        .where(GroupMember.group_id == group_id, GroupMember.left_at.is_(None))
        .order_by(GroupMember.joined_at, GroupMember.user_id)
    )
    return list(rows)


async def member_count(db: AsyncSession, group_id: uuid.UUID) -> int:
    return (
        await db.scalar(
            select(func.count())
            .select_from(GroupMember)
            .where(GroupMember.group_id == group_id, GroupMember.left_at.is_(None))
        )
    ) or 0
