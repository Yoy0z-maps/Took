"""열 시각이 된 그룹의 라운드를 연다. 여러 개 떠 있어도 그룹 잠금 때문에 한 번만 열린다."""

import asyncio
import logging
import random
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db.models import Group
from app.services.rounds import open_round_if_due

log = logging.getLogger("took.scheduler")


async def open_due_rounds(
    factory: async_sessionmaker[AsyncSession], now: datetime, rng: random.Random
) -> int:
    async with factory() as db:
        due = list(await db.scalars(select(Group.id).where(Group.next_open_at <= now)))
    opened = 0
    for group_id in due:
        try:
            async with factory() as db, db.begin():
                opened += await open_round_if_due(db, group_id, now, rng) is not None
        except Exception:  # 한 그룹의 실패가 다른 그룹을 막지 않게 한다. 다음 주기에 다시 시도된다.
            log.exception("round open failed group=%s", group_id)
    return opened


async def run_forever(factory: async_sessionmaker[AsyncSession], interval: float = 60) -> None:
    rng = random.SystemRandom()
    while True:
        try:
            if opened := await open_due_rounds(factory, datetime.now(UTC), rng):
                log.info("opened %d rounds", opened)
        except Exception:
            log.exception("scheduler tick failed")
        await asyncio.sleep(interval)
