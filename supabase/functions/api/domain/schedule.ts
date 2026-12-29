// 그룹의 하루는 그룹의 시간대를 따른다. 서머타임 때문에 시각 차이를 고정해 두지 않는다.
const DAY = 86_400_000;
const HOUR = 3_600_000;
const OPENING_HOUR = 9;
/** 시간대를 보내지 않는 예전 앱이 만든 그룹과, 운영 작업의 날짜 */
export const DEFAULT_ZONE = "Asia/Seoul";

const formats = new Map<string, Intl.DateTimeFormat>();

/** 그 지역 시계가 가리키는 시각을 UTC인 것처럼 센 값. */
function wallClock(at: Date, zone: string): number {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formats.set(zone, format);
  }
  const p = Object.fromEntries(format.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** 앱이 보낸 시간대 이름인가. "+09:00"처럼 이름이 아닌 것은 받지 않는다. */
export function isZone(value: unknown): value is string {
  if (typeof value !== "string" || !/^[A-Za-z][\w+/-]{1,60}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const dayNumber = (at: Date, zone: string) => Math.floor(wallClock(at, zone) / DAY);

/** at이 속한 그 지역 날짜("YYYY-MM-DD"). */
export const localDate = (at: Date, zone: string): string =>
  new Date(dayNumber(at, zone) * DAY).toISOString().slice(0, 10);

export const localHour = (at: Date, zone: string): number =>
  new Date(wallClock(at, zone)).getUTCHours();

/** 그 지역 날짜 day의 hour시. 24는 다음 날 0시다. */
export function localTime(day: string, hour: number, zone: string): Date {
  const wall = Date.parse(`${day}T00:00:00Z`) + hour * HOUR;
  // 처음 잡은 시각과 진짜 시각 사이에 서머타임이 바뀔 수 있어 한 번 더 맞춘다.
  const guess = wall - (wallClock(new Date(wall), zone) - wall);
  return new Date(wall - (wallClock(new Date(guess), zone) - guess));
}

/** at이 속한 날의 다음 날 09:00. */
export const nextOpening = (at: Date, zone: string): Date =>
  localTime(localDate(new Date(at), zone), 24 + OPENING_HOUR, zone);

/** 다음에 올 09:00. 아직 오늘의 09:00 전이면 오늘이다. */
export const upcomingOpening = (at: Date, zone: string): Date =>
  localHour(at, zone) < OPENING_HOUR
    ? localTime(localDate(at, zone), OPENING_HOUR, zone)
    : nextOpening(at, zone);

/** at이 속한 날짜의 공통 제시어 번호. firstDay("YYYY-MM-DD")가 1번이다. */
export const commonPromptSeq = (at: Date, firstDay: string, zone: string): number =>
  Math.max(1, dayNumber(at, zone) - Date.parse(`${firstDay}T00:00:00Z`) / DAY + 1);

/** 시작한 날을 1일째로 센 날짜 수. */
export const dayCount = (from: Date, now: Date, zone: string): number =>
  dayNumber(now, zone) - dayNumber(from, zone) + 1;
