// 한국은 서머타임이 없으므로 UTC+9 고정으로 계산한다.
const KST_OFFSET = 9 * 3_600_000;
const DAY = 86_400_000;
const OPENING_HOUR = 9;

const koreanDay = (at: Date) => Math.floor((at.getTime() + KST_OFFSET) / DAY);

/** at이 속한 한국 날짜의 다음 날 09:00. */
export const nextOpening = (at: Date): Date =>
  new Date((koreanDay(at) + 1) * DAY - KST_OFFSET + OPENING_HOUR * 3_600_000);

/** at이 속한 한국 날짜의 공통 제시어 번호. firstDay("YYYY-MM-DD")가 1번이다. */
export const commonPromptSeq = (at: Date, firstDay: string): number =>
  Math.max(1, koreanDay(at) - Date.parse(`${firstDay}T00:00:00Z`) / DAY + 1);

/** 시작한 날을 1일째로 센 한국 날짜 수. */
export const dayCount = (from: Date, now: Date): number => koreanDay(now) - koreanDay(from) + 1;

/** at이 속한 한국 날짜("YYYY-MM-DD"). */
export const koreanDate = (at: Date): string =>
  new Date(koreanDay(at) * DAY).toISOString().slice(0, 10);

export const koreanHour = (at: Date): number => new Date(at.getTime() + KST_OFFSET).getUTCHours();

/** 한국 날짜 day의 hour시. 24는 다음 날 0시다. */
export const koreanTime = (day: string, hour: number): Date =>
  new Date(Date.parse(`${day}T00:00:00Z`) - KST_OFFSET + hour * 3_600_000);
