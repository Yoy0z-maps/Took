import asyncio
import io
import random
import subprocess
import uuid
from datetime import UTC, date, datetime, timedelta

import httpx
import jwt
import pytest
from PIL import Image, ImageDraw
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api import routes
from app.core.config import Settings, get_settings
from app.db.models import Base, Prompt
from app.db.session import get_session
from app.domain.enums import Difficulty, PromptStatus
from app.domain.schedule import KST
from app.domain.text import normalize
from app.main import app
from app.workers.scheduler import open_due_rounds

SECRET = "test-secret-that-is-long-enough-32b"
DB_URL = "postgresql+asyncpg://took:took@localhost:55432/took_test"
PROMPTS = ["선인장", "졸린 사자", "문어"]


@pytest.fixture(scope="session", autouse=True)
def schema():
    async def reset():
        engine = create_async_engine(DB_URL)
        async with engine.begin() as c:
            await c.execute(text("DROP SCHEMA public CASCADE"))
            await c.execute(text("CREATE SCHEMA public"))
        await engine.dispose()

    asyncio.run(reset())
    # 모델이 아니라 실제 마이그레이션으로 만든 스키마에서 테스트한다.
    import os

    subprocess.run(
        ["alembic", "upgrade", "head"],
        check=True,
        capture_output=True,
        env={**os.environ, "TOOK_DATABASE_URL": DB_URL},
    )


@pytest.fixture
def settings(monkeypatch, tmp_path) -> Settings:
    values = Settings(
        _env_file=None,
        database_url=DB_URL,
        jwt_secret=SECRET,
        jwks_url="",
        storage_dir=tmp_path,
        first_prompt_date=date(2026, 12, 28),
        supabase_url="",
    )
    for module in (
        "api.routes",
        "core.security",
        "services.turns",
        "services.groups",
        "services.prompts",
    ):
        monkeypatch.setattr(f"app.{module}.get_settings", lambda: values)
    get_settings.cache_clear()
    return values


class World:
    """시계를 직접 돌리며 API만으로 게임을 진행하는 테스트 도우미."""

    def __init__(self, factory, client):
        self.factory, self.client = factory, client
        self.now = datetime(2026, 12, 28, 12, 0, tzinfo=KST)
        self.names: dict[str, str] = {}

    async def call(self, user, method, path, expect=200, **kwargs):
        headers = {"Authorization": f"Bearer {token(user)}", **kwargs.pop("headers", {})}
        r = await self.client.request(method, f"/api/v1{path}", headers=headers, **kwargs)
        assert r.status_code == expect, r.text
        is_json = r.content and r.headers.get("content-type") == "application/json"
        return r.json() if is_json else r.content

    async def user(self, name) -> str:
        user = str(uuid.uuid4())
        self.names[user] = name
        await self.call(user, "PUT", "/me", json={"nickname": name})
        return user

    async def group(self, size, users=None):
        users = users or [await self.user(f"친구{i}") for i in range(size)]
        group = await self.call(users[0], "POST", "/groups", 201, json={"name": "우리"})
        for u in users[1:]:
            await self.call(u, "POST", "/groups/join", json={"code": group["join_code"]})
        return group["id"], users

    async def tick(self, **delta):
        self.now += timedelta(**delta)
        return await open_due_rounds(self.factory, self.now, random.Random(1))

    async def current(self, group, user):
        return await self.call(user, "GET", f"/groups/{group}/rounds/current")

    async def order(self, group, user):
        return [s["user_id"] for s in (await self.current(group, user))["steps"]]

    async def play(self, group, user, answer="모르겠다", expect=200, key=None):
        turn = (await self.current(group, user))["my_turn"]
        headers = {"Idempotency-Key": key or str(uuid.uuid4())}
        if turn["role"] == "DRAW":
            return await self.call(
                user, "POST", f"/turns/{turn['turn_id']}/drawing", expect,
                headers=headers, files={"file": ("d.png", drawing(), "image/png")},
            )  # fmt: skip
        return await self.call(
            user, "POST", f"/turns/{turn['turn_id']}/text", expect,
            headers=headers, json={"text": answer},
        )  # fmt: skip


def token(user):
    exp = datetime.now(UTC) + timedelta(hours=1)
    return jwt.encode({"sub": user, "aud": "authenticated", "exp": exp}, SECRET, "HS256")


def drawing(blank=False) -> bytes:
    image = Image.new("RGB", (200, 200), "white")
    if not blank:
        ImageDraw.Draw(image).ellipse((40, 40, 160, 160), outline="black", width=5)
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


@pytest.fixture
async def world(settings, monkeypatch):
    engine = create_async_engine(DB_URL, poolclass=NullPool)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db, db.begin():
        tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
        await db.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
        db.add_all(
            Prompt(seq=i, text=t, normalized=normalize(t), difficulty=Difficulty.EASY,
                   aliases=[], status=PromptStatus.PUBLISHED)
            for i, t in enumerate(PROMPTS, 1)
        )  # fmt: skip

    async def session():
        async with factory() as db:
            yield db

    app.dependency_overrides[get_session] = session
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        w = World(factory, client)
        monkeypatch.setattr(routes, "_now", lambda: w.now)
        yield w
    app.dependency_overrides.clear()
    await engine.dispose()
