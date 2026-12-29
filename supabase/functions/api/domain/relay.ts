import { type Content, outputOf, type Role } from "./types.ts";

export const MIN_MEMBERS = 2;
export const MAX_MEMBERS = 5;

/** 남은 count명의 역할. 마지막은 항상 GUESS이고 그림을 본다. 불가능하면 null. */
export function planRoles(count: number, firstInput: Content): Role[] | null {
  if (count < 1) return null;
  if (count === 1) return firstInput === "DRAWING" ? ["GUESS"] : null;
  // 뒤에서부터 GUESS, DRAW, 글, DRAW, 글 ...
  const roles = Array.from({ length: count }, (_, i): Role => {
    const back = count - 1 - i;
    return back === 0 ? "GUESS" : back % 2 ? "DRAW" : "DESCRIBE";
  });
  if (roles[0] === "DESCRIBE" && firstInput !== "DRAWING") roles[0] = "HINT";
  return roles;
}

/**
 * 진행 중 누군가 빠졌을 때 남은 역할을 다시 정한다.
 * 이미 작업 중인 사람의 역할은 가능하면 유지하고, 릴레이를 끝낼 수 없으면 null.
 */
export function replanRoles(
  waiting: number,
  lastOutput: Content,
  activeRole: Role | null,
): { active: Role | null; waiting: Role[] } | null {
  if (activeRole === null) {
    const roles = planRoles(waiting, lastOutput);
    return roles && { active: null, waiting: roles };
  }
  const kept = activeRole === "GUESS" ? null : planRoles(waiting, outputOf(activeRole));
  if (kept) return { active: activeRole, waiting: kept };
  const roles = planRoles(waiting + 1, lastOutput);
  return roles && { active: roles[0], waiting: roles.slice(1) };
}

/** 무작위 순서. 이미 제시어를 본 사람은 가능하면 마지막(추측)에 두지 않는다. */
export function assignOrder<T>(members: T[], knowsPrompt: Set<T>, random: () => number): T[] {
  const order = [...members];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const last = order.length - 1;
  if (knowsPrompt.has(order[last])) {
    const candidates = order.flatMap((m, i) => (knowsPrompt.has(m) ? [] : [i]));
    if (candidates.length) {
      const i = candidates[Math.floor(random() * candidates.length)];
      [order[i], order[last]] = [order[last], order[i]];
    }
  }
  return order;
}
