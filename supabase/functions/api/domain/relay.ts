import type { Content, Role } from "./types.ts";

export const MIN_MEMBERS = 2;
export const MAX_MEMBERS = 5;

/** 남은 count명의 역할. 모두 앞 그림을 보고 다시 그리고 마지막 사람만 맞힌다. 맞힐 그림이 없으면 null. */
export function planRoles(count: number, firstInput: Content): Role[] | null {
  if (count < 1 || (count === 1 && firstInput !== "DRAWING")) return null;
  return Array.from({ length: count }, (_, i): Role => (i < count - 1 ? "DRAW" : "GUESS"));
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
