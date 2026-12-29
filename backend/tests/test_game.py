import asyncio
import uuid

import pytest
from sqlalchemy import select

from app.db.models import Outbox, Prompt
from app.domain.enums import Difficulty, PromptStatus
from app.services import prompts
from tests.conftest import PROMPTS, drawing, token


async def pushes(world, kind):
    async with world.factory() as db:
        return list(await db.scalars(select(Outbox).where(Outbox.kind == kind).order_by(Outbox.id)))


def code(body):
    return body["error"]["code"]


@pytest.mark.parametrize("size", [2, 3, 4, 5])
async def test_full_relay(world, size):
    group, users = await world.group(size)
    assert await world.tick() == 0  # 만든 날에는 시작하지 않는다
    assert await world.tick(hours=21) == 1  # 다음 날 09:00
    order = await world.order(group, users[0])
    assert sorted(order) == sorted(users)

    for i, user in enumerate(order):
        turn = (await world.current(group, user))["my_turn"]
        given = await world.call(user, "GET", f"/turns/{turn['turn_id']}/input")
        assert (given["text"] == PROMPTS[0]) == (i == 0)
        if i == size - 1:
            assert turn["role"] == "GUESS" and given["kind"] == "DRAWING"
        await world.play(group, user, PROMPTS[0] if i == size - 1 else "뾰족한 초록 식물")

    [done] = await world.call(users[0], "GET", f"/groups/{group}/rounds")
    assert done["guessed_correctly"] is True
    result = await world.call(users[0], "GET", f"/rounds/{done['round_id']}/result")
    assert result["prompt"] == PROMPTS[0] and len(result["steps"]) == size
    assert len(await pushes(world, "YOUR_TURN")) == size
    for push in await pushes(world, "YOUR_TURN") + await pushes(world, "ROUND_COMPLETED"):
        assert PROMPTS[0] not in str(push.payload)


async def test_next_prompt_waits_for_completion(world):
    group, users = await world.group(2)
    await world.tick(hours=21)
    first, second = await world.order(group, users[0])
    await world.play(group, first)
    assert await world.tick(days=3) == 0  # 며칠이 지나도 같은 제시어
    assert (await world.current(group, second))["prompt_seq"] == 1

    await world.play(group, second)  # 09:00에 완성
    assert await world.tick(hours=14) == 0  # 같은 날 23:00
    assert await world.tick(hours=10) == 1  # 다음 날 09:00
    assert (await world.current(group, second))["prompt_seq"] == 2


async def test_groups_share_sequence_and_late_joiner_follows_group(world):
    a, users_a = await world.group(2)
    b, users_b = await world.group(2)
    assert await world.tick(hours=21) == 2
    assert (await world.current(a, users_a[0]))["prompt_seq"] == 1
    assert (await world.current(b, users_b[0]))["prompt_seq"] == 1
    for user in await world.order(a, users_a[0]):
        await world.play(a, user)
    await world.tick(days=1)

    late = await world.user("늦은친구")
    info = await world.call(users_a[0], "GET", f"/groups/{a}")
    await world.call(late, "POST", "/groups/join", json={"code": info["join_code"].lower()})
    now = await world.current(a, late)
    assert now["prompt_seq"] == 2 and now["my_turn"] is None  # 이번 회차는 구경
    assert await world.call(late, "GET", f"/groups/{a}/rounds") == []  # 가입 전 기록은 안 보인다
    for user in await world.order(a, users_a[0]):
        await world.play(a, user)
    await world.tick(days=1)
    now = await world.current(a, late)
    assert now["prompt_seq"] == 3 and now["my_turn"]


async def test_group_starts_at_prompt_of_its_creation_day(world):
    old, old_users = await world.group(2)
    await world.tick(days=2)  # 12월 30일, old는 아직 1번을 완성하지 못했다
    a, users_a = await world.group(2)
    b, users_b = await world.group(2)
    await world.tick(days=1)
    assert (await world.current(old, old_users[0]))["prompt_seq"] == 1
    assert (await world.current(a, users_a[0]))["prompt_seq"] == 3
    assert (await world.current(b, users_b[0]))["prompt_seq"] == 3


async def test_join_rules(world):
    group, users = await world.group(5)
    info = await world.call(users[0], "GET", f"/groups/{group}")
    extra = await world.user("여섯째")
    join = {"json": {"code": info["join_code"]}}
    assert code(await world.call(extra, "POST", "/groups/join", 409, **join)) == "GROUP_FULL"
    await world.call(users[1], "POST", "/groups/join", **join)  # 이미 멤버면 성공
    await world.call(extra, "GET", f"/groups/{group}", 404)
    await world.call(users[1], "POST", f"/groups/{group}/join-code", 403)
    await world.call(users[0], "POST", f"/groups/{group}/join-code")
    await world.call(users[1], "DELETE", f"/groups/{group}/members/{users[1]}", 204)
    await world.call(extra, "POST", "/groups/join", 404, **join)  # 예전 코드


async def test_concurrent_join_never_exceeds_capacity(world):
    group, users = await world.group(4)
    info = await world.call(users[0], "GET", f"/groups/{group}")
    extras = [await world.user(f"동시{i}") for i in range(4)]
    headers = [{"Authorization": f"Bearer {token(u)}"}
               for u in extras]  # fmt: skip
    responses = await asyncio.gather(
        *(world.client.post("/api/v1/groups/join", json={"code": info["join_code"]}, headers=h)
          for h in headers)
    )  # fmt: skip
    assert sorted(r.status_code for r in responses) == [200, 409, 409, 409]


async def test_one_person_group_never_opens(world):
    group, users = await world.group(1)
    assert await world.tick(days=5) == 0


async def test_concurrent_schedulers_open_once(world):
    await world.group(3)
    world.now = world.now.replace(day=29, hour=9)
    assert sum(await asyncio.gather(*(world.tick() for _ in range(4)))) == 1


async def test_unpublished_prompt_holds_then_opens(world):
    group, users = await world.group(2)
    async with world.factory() as db, db.begin():
        first = await db.scalar(select(Prompt).where(Prompt.seq == 1))
        first.seq, first.status = None, PromptStatus.APPROVED
    assert await world.tick(days=1) == 0
    async with world.factory() as db, db.begin():
        first = await db.scalar(select(Prompt).where(Prompt.seq.is_(None)))
        first.seq, first.status = 1, PromptStatus.PUBLISHED
    assert await world.tick(minutes=1) == 1


async def test_retries_and_wrong_turns(world):
    group, users = await world.group(2)
    await world.tick(hours=21)
    first, second = await world.order(group, users[0])
    assert code(await world.play(group, second, expect=409)) == "TURN_NOT_ACTIVE"
    turn = (await world.current(group, second))["my_turn"]["turn_id"]
    await world.call(first, "GET", f"/turns/{turn}/input", 404)
    await world.call(second, "GET", f"/turns/{turn}/input", 409)

    key = str(uuid.uuid4())
    await world.play(group, first, key=key)
    await world.play(group, first, key=key)  # 같은 요청 재시도
    assert code(await world.play(group, first, expect=409)) == "ALREADY_SUBMITTED"
    assert len(await pushes(world, "YOUR_TURN")) == 2

    results = await asyncio.gather(
        *(world.play(group, second, key=str(uuid.uuid4())) for _ in range(3)),
        return_exceptions=True,
    )
    assert sum(isinstance(r, dict) for r in results) == 1
    assert len(await pushes(world, "ROUND_COMPLETED")) == 2


async def test_bad_drawings_and_hints(world):
    group, users = await world.group(3)
    await world.tick(hours=21)
    first, second, _ = await world.order(group, users[0])
    leaked = await world.play(group, first, "이건 선 인 장!", expect=422)
    assert code(leaked) == "HINT_REVEALS_PROMPT"
    await world.play(group, first, "뾰족한 식물")
    turn = (await world.current(group, second))["my_turn"]["turn_id"]
    for data, expected in ((drawing(blank=True), "EMPTY_DRAWING"), (b"nope", "VALIDATION_ERROR")):
        body = await world.call(
            second, "POST", f"/turns/{turn}/drawing", 422,
            headers={"Idempotency-Key": "12345678"}, files={"file": ("d.png", data)},
        )  # fmt: skip
        assert code(body) == expected


async def test_nudge(world):
    group, users = await world.group(3)
    path = f"/groups/{group}/nudge"
    assert code(await world.call(users[0], "POST", path, 409)) == "NO_ACTIVE_TURN"
    await world.tick(hours=21)
    first, second, third = await world.order(group, users[0])
    assert code(await world.call(first, "POST", path, 409)) == "CANNOT_NUDGE_SELF"
    assert code(await world.call(second, "POST", path, 409)) == "NUDGE_TOO_SOON"
    await world.tick(hours=1)
    await world.call(second, "POST", path)
    assert code(await world.call(second, "POST", path, 409)) == "NUDGE_TOO_SOON"
    await world.call(third, "POST", path)  # 다른 사람은 따로 찌를 수 있다
    sent = await pushes(world, "NUDGE")
    assert [str(p.recipient_id) for p in sent] == [first, first]
    assert world.names[second] in sent[0].payload["body"]
    outsider = await world.user("남")
    await world.call(outsider, "POST", path, 404)


async def test_widget_states(world):
    group, users = await world.group(4)

    async def widget(user):
        return await world.call(user, "GET", f"/groups/{group}/widget")

    assert (await widget(users[0]))["state"] == "IDLE"
    await world.tick(hours=21)
    a, b, c, d = await world.order(group, users[0])
    assert (await widget(a))["text"] == PROMPTS[0]
    waiting = await widget(b)
    assert waiting["state"] == "WAITING" and waiting["active_nickname"] == world.names[a]
    assert PROMPTS[0] not in str(waiting)

    await world.play(group, a)
    assert (await widget(a))["state"] == "LATEST_DRAWING"
    assert (await widget(b))["state"] == "MY_TURN"
    await world.play(group, b, "초록색 풍선")
    assert (await widget(c))["text"] == "초록색 풍선"
    seen = await widget(d)  # 글이 최신이어도 가장 최근 '그림'을, 흐리게 보여준다
    assert seen["state"] == "LATEST_DRAWING" and seen["drawing_by"] == world.names[a]
    assert seen["blurred"] and seen["nudge_available_at"] and not (await widget(c))["blurred"]
    blurred = seen["drawing_url"].removeprefix("/api/v1")
    original = blurred.removesuffix("/blurred")
    assert (await world.call(d, "GET", blurred)).startswith(b"\x89PNG")
    await world.call(d, "GET", original, 404)  # 원본은 받을 수 없다
    outsider = await world.user("남")
    await world.call(outsider, "GET", blurred, 404)

    await world.play(group, c)
    await world.play(group, d)
    done = await widget(b)
    assert done["state"] == "COMPLETED" and done["drawing_by"] == world.names[c]
    assert not done["blurred"]
    await world.call(d, "GET", original)  # 완성되면 모두 원본을 본다
    await world.call(d, "GET", blurred, 404)


async def test_secrets_do_not_leak_before_completion(world):
    group, users = await world.group(3)
    await world.tick(hours=21)
    order = await world.order(group, users[0])
    for user in order[1:]:
        view = await world.current(group, user)
        assert PROMPTS[0] not in str(view) and "HINT" not in str(view)
        await world.call(user, "GET", f"/rounds/{view['round_id']}/result", 409)


async def test_leaving_active_member_unblocks_round(world):
    group, users = await world.group(4)
    await world.tick(hours=21)
    a, b, c, d = await world.order(group, users[0])
    await world.play(group, a)
    await world.call(b, "DELETE", f"/groups/{group}/members/{b}", 204)
    assert (await world.current(group, c))["my_turn"] | {"turn_id": 0} == {
        "turn_id": 0, "role": "DRAW", "status": "ACTIVE",
    }  # fmt: skip
    await world.play(group, c)
    await world.play(group, d)
    assert len(await world.call(a, "GET", f"/groups/{group}/rounds")) == 1
    await world.call(b, "GET", f"/groups/{group}", 404)


async def test_unfinishable_round_restarts_same_prompt(world):
    group, users = await world.group(2)
    await world.tick(hours=21)
    first, second = await world.order(group, users[0])
    await world.call(second, "DELETE", f"/groups/{group}/members/{second}", 204)
    assert await world.current(group, first) is None
    assert await world.tick(days=2) == 0

    friend = await world.user("새친구")
    info = await world.call(first, "GET", f"/groups/{group}")
    await world.call(friend, "POST", "/groups/join", json={"code": info["join_code"]})
    assert await world.tick(days=1) == 1
    assert (await world.current(group, first))["prompt_seq"] == 1
    # 이미 제시어를 본 사람은 추측을 맡지 않는다
    assert await world.order(group, first) == [first, friend]


async def test_prompt_lifecycle(world):
    async with world.factory() as db, db.begin():
        week = [
            prompts.Candidate(text=t, difficulty=Difficulty.EASY, aliases=[]) for t in ("컵", "배")
        ]
        cup, ship = await prompts.add_pending(db, week)
        await prompts.review(db, [ship.id], approve=True)
        await prompts.review(db, [cup.id], approve=False)
        assert [(p.text, p.seq) for p in await prompts.publish(db)] == [("배", 4)]
        assert await prompts.publish(db) == []
        with pytest.raises(ValueError):
            await prompts.review(db, [ship.id], approve=False)
        assert await prompts.days_left(db, world.now) == 4


async def test_requires_login(world):
    r = await world.client.get("/api/v1/groups")
    assert r.status_code == 401
    r = await world.client.get("/api/v1/groups", headers={"Authorization": "Bearer nope"})
    assert r.status_code == 401
