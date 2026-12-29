"""제시어 수명주기: 생성(PENDING) → 관리자 검수(APPROVED/REJECTED) → 배포(PUBLISHED, 순번 부여)."""

from collections.abc import Sequence
from datetime import datetime
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import Group, Prompt
from app.domain.enums import Difficulty, PromptStatus
from app.domain.schedule import common_prompt_seq
from app.domain.text import normalize

WEEKLY = {Difficulty.EASY: 4, Difficulty.NORMAL: 3}

SYSTEM = """\
너는 친구들끼리 하는 그림 릴레이 게임의 한국어 제시어를 만든다.
첫 사람이 제시어를 보고 그림을 그리고, 뒷사람들이 그림과 짧은 글로 이어 전달한 뒤, \
마지막 사람이 처음 제시어를 맞힌다.

난이도
- EASY: 명사 하나. 예: 우산, 문어
- NORMAL: 형용사(관형형) + 명사. 예: 졸린 사자, 화난 감자

좋은 제시어
- 손가락으로 1~2분 안에 그릴 수 있고, 그림만 보고 떠올릴 수 있다.
- 대학생 친구들이 웃을 만한 엉뚱함이 있되 누구나 아는 말이다.
- 한 주 안에서 소재(동물, 음식, 사물, 장소 등)가 겹치지 않는다.

쓰지 않는 것: 실존 인물, 상표, 캐릭터, 정치, 종교, 성적이거나 폭력적인 소재, 외모나 집단 비하, 추상 명사.

aliases에는 정답으로 인정할 같은 뜻의 표현만 넣고, 없으면 비워 둔다. 띄어쓰기 차이는 넣지 않는다."""


class Candidate(BaseModel):
    text: str
    difficulty: Literal["EASY", "NORMAL"]
    aliases: list[str]


class Batch(BaseModel):
    prompts: list[Candidate]


def pick_week(candidates: Sequence[Candidate], used: set[str]) -> list[Candidate]:
    """형식이 맞고 겹치지 않는 후보로 난이도별 정원을 채우고, 쉬움과 보통을 번갈아 놓는다."""
    seen = set(used)
    pools: dict[str, list[Candidate]] = {d: [] for d in WEEKLY}
    for c in candidates:
        c.text = " ".join(c.text.split())
        words, key = len(c.text.split()), normalize(c.text)
        well_formed = words == 1 if c.difficulty == Difficulty.EASY else words == 2
        if not key or len(c.text) > 40 or not well_formed or key in seen:
            continue
        if len(pools[c.difficulty]) < WEEKLY[Difficulty(c.difficulty)]:
            seen.add(key)
            pools[c.difficulty].append(c)
    if any(len(pools[d]) < n for d, n in WEEKLY.items()):
        raise ValueError("쓸 수 있는 후보가 모자랍니다. 다시 생성해 주세요.")
    easy, normal = pools[Difficulty.EASY], pools[Difficulty.NORMAL]
    return [(easy if i % 2 == 0 else normal)[i // 2] for i in range(len(easy) + len(normal))]


async def used_texts(db: AsyncSession) -> list[str]:
    return list(await db.scalars(select(Prompt.text).order_by(Prompt.id)))


def ask_llm(used: Sequence[str]) -> list[Candidate]:
    from openai import OpenAI

    request = (
        f"EASY {WEEKLY[Difficulty.EASY] * 2}개, NORMAL {WEEKLY[Difficulty.NORMAL] * 2}개를 "
        "좋은 순서대로 만들어 줘.\n이미 쓴 제시어(같거나 비슷한 것 금지): "
        + (", ".join(used) or "없음")
    )
    settings = get_settings()
    response = OpenAI(api_key=settings.openai_api_key).responses.parse(
        model=settings.prompt_model,
        instructions=SYSTEM,
        input=request,
        text_format=Batch,
    )
    if response.output_parsed is None:
        raise RuntimeError(f"제시어 생성 실패: {response.status}")
    return response.output_parsed.prompts


async def add_pending(db: AsyncSession, week: Sequence[Candidate]) -> list[Prompt]:
    rows = [
        Prompt(
            text=c.text,
            normalized=normalize(c.text),
            difficulty=Difficulty(c.difficulty),
            aliases=c.aliases,
            status=PromptStatus.PENDING,
        )
        for c in week
    ]
    for row in rows:  # 한 줄씩 넣어 id 순서가 목록 순서와 같게 한다.
        db.add(row)
        await db.flush()
    return rows


async def review(db: AsyncSession, ids: Sequence[int], approve: bool) -> list[Prompt]:
    rows = list(
        await db.scalars(
            select(Prompt)
            .where(Prompt.id.in_(ids), Prompt.status != PromptStatus.PUBLISHED)
            .with_for_update()
        )
    )
    if len(rows) != len(set(ids)):
        raise ValueError("없거나 이미 배포된 제시어가 섞여 있습니다.")
    for row in rows:
        row.status = PromptStatus.APPROVED if approve else PromptStatus.REJECTED
    return rows


async def publish(db: AsyncSession) -> list[Prompt]:
    """승인된 제시어에 빈틈없는 다음 순번을 붙인다."""
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('took.publish'))"))
    last = await db.scalar(select(func.max(Prompt.seq))) or 0
    rows = list(
        await db.scalars(
            select(Prompt).where(Prompt.status == PromptStatus.APPROVED).order_by(Prompt.id)
        )
    )
    for seq, row in enumerate(rows, start=last + 1):
        row.seq, row.status = seq, PromptStatus.PUBLISHED
    await db.flush()
    return rows


async def days_left(db: AsyncSession, now: datetime) -> int:
    """오늘 새로 만든 그룹과 가장 앞선 그룹 중 더 앞선 쪽 기준으로 남은 제시어 수."""
    last = await db.scalar(select(func.max(Prompt.seq))) or 0
    front = await db.scalar(select(func.max(Group.next_prompt_seq)))
    today = common_prompt_seq(now, get_settings().first_prompt_date)
    return last - max(front or 1, today) + 1
