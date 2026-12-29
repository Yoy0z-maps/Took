const GRACE = 3_600_000; // 차례가 시작되고 1시간은 찌를 수 없다
const COOLDOWN = 3_600_000; // 같은 사람은 같은 차례를 1시간에 한 번만

export function nudgeAvailableAt(activatedAt: Date, lastSentAt: Date | null): Date {
  const first = activatedAt.getTime() + GRACE;
  return new Date(lastSentAt ? Math.max(first, lastSentAt.getTime() + COOLDOWN) : first);
}
