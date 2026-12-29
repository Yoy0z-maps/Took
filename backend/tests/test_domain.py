import random
from datetime import UTC, datetime, timedelta

import pytest

from app.domain.enums import Content, Role, output_of
from app.domain.nudge import available_at
from app.domain.relay import assign_order, plan_roles, replan_roles
from app.domain.schedule import KST, next_opening
from app.domain.text import is_correct, reveals
from app.services.prompts import Candidate, pick_week

H, D, S, G = Role.HINT, Role.DRAW, Role.DESCRIBE, Role.GUESS


@pytest.mark.parametrize(
    ("count", "roles"),
    [(2, [D, G]), (3, [H, D, G]), (4, [D, S, D, G]), (5, [H, D, S, D, G])],
)
def test_roles_from_prompt(count, roles):
    assert plan_roles(count, Content.PROMPT) == roles


@pytest.mark.parametrize("count", range(1, 6))
@pytest.mark.parametrize("given", list(Content))
def test_every_plan_is_playable(count, given):
    roles = plan_roles(count, given)
    if roles is None:
        assert count == 1 and given is not Content.DRAWING
        return
    assert roles[-1] is G and G not in roles[:-1]
    for role in roles:
        if role in (S, G):
            assert given is Content.DRAWING
        if role is H:
            assert given is not Content.DRAWING
        given = output_of(role)


def test_replan_keeps_active_role_when_possible():
    # DRAW 작업 중, 뒤에 GUESS 한 명만 남음
    assert replan_roles(1, Content.PROMPT, D) == (D, [G])
    # HINT 작업 중인데 뒤에 한 명뿐이면 그릴 사람이 없으므로 역할을 바꾼다
    assert replan_roles(1, Content.PROMPT, H) == (D, [G])
    # 그림을 보고 설명하던 사람이 마지막이 되면 추측한다
    assert replan_roles(0, Content.DRAWING, S) == (G, [])
    # 제시어를 본 사람 혼자 남으면 끝낼 수 없다
    assert replan_roles(0, Content.PROMPT, D) is None


def test_guesser_has_not_seen_prompt_when_avoidable():
    for seed in range(50):
        assert assign_order("abc", {"a", "b"}, random.Random(seed))[-1] == "c"
        assert sorted(assign_order("ab", {"a", "b"}, random.Random(seed))) == ["a", "b"]


@pytest.mark.parametrize(
    ("closed", "opens"),
    [("2026-12-28T23:59", "2026-12-29T09:00"), ("2026-12-29T00:01", "2026-12-30T09:00")],
)
def test_next_opening_is_the_following_korean_day(closed, opens):
    at = datetime.fromisoformat(closed).replace(tzinfo=KST).astimezone(UTC)
    assert next_opening(at) == datetime.fromisoformat(opens).replace(tzinfo=KST)


def test_answers_ignore_spacing_and_accept_aliases():
    assert is_correct(" 졸린사자! ", "졸린 사자", [])
    assert is_correct("잠 오는 사자", "졸린 사자", ["잠오는 사자"])
    assert not is_correct("사자", "졸린 사자", [])
    assert not is_correct("!!", "졸린 사자", [])
    assert reveals("아주 졸린 사 자", "졸린 사자")


def test_nudge_timing():
    start = datetime(2026, 12, 28, tzinfo=UTC)
    hour = timedelta(hours=1)
    assert available_at(start, None) == start + hour
    assert available_at(start, start + 3 * hour) == start + 4 * hour


def test_weekly_batch_is_filtered_and_interleaved():
    def c(text, difficulty):
        return Candidate(text=text, difficulty=difficulty, aliases=[])

    easy = [c(t, "EASY") for t in ("문어", "두 단어", "우산", "우산", "감자", "로봇", "사자")]
    normal = [c(t, "NORMAL") for t in ("하나", "졸린 곰", "화난 무", "작은 배", "큰 별")]
    week = pick_week(easy + normal, used={"문어"})
    assert [p.text for p in week] == [
        "우산", "졸린 곰", "감자", "화난 무", "로봇", "작은 배", "사자",
    ]  # fmt: skip
    with pytest.raises(ValueError):
        pick_week(easy, used=set())
