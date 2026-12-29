"""순서와 역할 배정. DB를 모르는 순수 규칙."""

import random
from collections.abc import Collection, Sequence

from app.domain.enums import Content, Role, output_of

MIN_MEMBERS = 2
MAX_MEMBERS = 5


def plan_roles(count: int, first_input: Content) -> list[Role] | None:
    """남은 count명의 역할. 마지막은 항상 GUESS이고 그림을 본다. 불가능하면 None."""
    if count < 1:
        return None
    if count == 1:
        return [Role.GUESS] if first_input is Content.DRAWING else None
    # 뒤에서부터 GUESS, DRAW, 글, DRAW, 글 ...
    roles = [
        Role.GUESS if back == 0 else Role.DRAW if back % 2 else Role.DESCRIBE
        for back in reversed(range(count))
    ]
    if roles[0] is Role.DESCRIBE and first_input is not Content.DRAWING:
        roles[0] = Role.HINT
    return roles


def replan_roles(
    waiting: int, last_output: Content, active_role: Role | None
) -> tuple[Role | None, list[Role]] | None:
    """진행 중 누군가 빠졌을 때 남은 역할을 다시 정한다.

    이미 작업 중인 사람의 역할은 가능하면 유지하고, 안 될 때만 함께 바꾼다.
    릴레이를 끝낼 수 없으면 None.
    """
    if active_role is None:
        roles = plan_roles(waiting, last_output)
        return (None, roles) if roles else None
    if active_role is not Role.GUESS and (kept := plan_roles(waiting, output_of(active_role))):
        return active_role, kept
    roles = plan_roles(waiting + 1, last_output)
    return (roles[0], roles[1:]) if roles else None


def assign_order[T](
    members: Sequence[T], knows_prompt: Collection[T], rng: random.Random
) -> list[T]:
    """무작위 순서. 다른 그룹에서 이미 제시어를 본 사람은 가능하면 마지막(추측)에 두지 않는다."""
    order = list(members)
    rng.shuffle(order)
    if order[-1] in knows_prompt:
        candidates = [i for i, m in enumerate(order) if m not in knows_prompt]
        if candidates:
            i = rng.choice(candidates)
            order[i], order[-1] = order[-1], order[i]
    return order
