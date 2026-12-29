// 그림 대결, 4초 챌린지, 라이어 게임의 순수 규칙.
import { invalid } from "../errors.ts";
import { ERRORS } from "../i18n.ts";
import { localTime } from "./schedule.ts";

export type Mode = "BATTLE" | "CHALLENGE" | "LIAR";
export const MODES: Mode[] = ["BATTLE", "CHALLENGE", "LIAR"];

/** 툭AI가 쓰는 OpenAI를 제공하면 안 되는 지역(중국 본토, 홍콩, 마카오). 이곳의 그룹에서는 툭AI를 끈다. */
const NO_AI_ZONES = new Set([
  "Asia/Shanghai",
  "Asia/Urumqi",
  "Asia/Chongqing",
  "Asia/Chungking",
  "Asia/Harbin",
  "Asia/Kashgar",
  "PRC",
  "Asia/Hong_Kong",
  "Hongkong",
  "Asia/Macau",
  "Asia/Macao",
]);
export const aiAvailable = (zone: string): boolean => !NO_AI_ZONES.has(zone);

/** DB 함수 games_to_open의 인원과 같아야 한다. */
export const MIN_PLAYERS: Record<Mode, number> = { BATTLE: 3, CHALLENGE: 2, LIAR: 4 };
export const DRAW_SECONDS: Record<Mode, number> = { BATTLE: 60, CHALLENGE: 4, LIAR: 60 };
export const MIN_LIAR_VOTERS = 3;

const COUNTDOWN = 3_000;
/** 그리기가 끝난 뒤 그림을 보내는 데 주는 시간. 그리는 시간이 늘어나는 것은 아니다. */
const UPLOAD_GRACE = 60_000;
const TURN = 3 * 3_600_000;

/** 앱의 "3, 2, 1"부터 그림이 도착할 때까지. */
export const submitBy = (mode: Mode, startedAt: Date): Date =>
  new Date(startedAt.getTime() + COUNTDOWN + DRAW_SECONDS[mode] * 1000 + UPLOAD_GRACE);

/** 시작한 뒤 화면을 다시 열었을 때 남은 그리기 시간. */
export const drawMsLeft = (mode: Mode, startedAt: Date, now: Date): number => {
  const limit = DRAW_SECONDS[mode] * 1000;
  return Math.max(0, Math.min(limit, limit + COUNTDOWN - (now.getTime() - startedAt.getTime())));
};

export function deadlines(
  mode: Mode,
  day: string,
  zone: string,
): { submit: Date; vote: Date | null } {
  return mode === "CHALLENGE"
    ? { submit: localTime(day, 24, zone), vote: null }
    : { submit: localTime(day, 20, zone), vote: localTime(day, 23, zone) };
}

export const turnDeadline = (activatedAt: Date, sessionDeadline: Date): Date =>
  new Date(Math.min(activatedAt.getTime() + TURN, sessionDeadline.getTime()));

export interface Score {
  human: number;
  ai: number;
  total: number;
}

/**
 * 총득표 = 친구 표 + 툭AI 표(최대 1). 공동 우승을 허용한다.
 * 친구가 아무도 투표하지 않았으면 우승은 없고, 툭AI의 픽은 표로 세지 않는다.
 */
export function tallyBattle(candidates: string[], votes: string[], aiPick: string | null) {
  const scores = new Map<string, Score>();
  for (const id of candidates) {
    const human = votes.filter((v) => v === id).length;
    const ai = votes.length && aiPick === id ? 1 : 0;
    scores.set(id, { human, ai, total: human + ai });
  }
  const top = (key: keyof Score) => {
    const best = Math.max(0, ...[...scores.values()].map((s) => s[key]));
    return best && votes.length ? candidates.filter((id) => scores.get(id)![key] === best) : [];
  };
  return { scores, winners: top("total"), friendsChoice: top("human") };
}

/** 라이어가 단독 최다 득표면 true, 다른 사람이 최다이거나 동률이면 false. 표가 모자라면 무승부로 null. */
export function liarCaught(votes: string[], liar: string): boolean | null {
  if (votes.length < MIN_LIAR_VOTERS) return null;
  const { friendsChoice } = tallyBattle([...new Set(votes)], votes, null);
  return friendsChoice.length === 1 && friendsChoice[0] === liar;
}

export interface Stroke {
  color: string;
  width: number;
  points: number[];
}

const MAX_STROKES = 100;
const MAX_POINTS = 4_000; // 4초 동안 초당 240번 받는 화면에서도 960점이다.

/** 4초 챌린지에서 새로 그은 선만 받는다. 앞 사람의 선을 덮어 지우지 못하게 흰색은 거부한다. */
export function parseStrokes(value: unknown): Stroke[] {
  const bad = () => invalid(ERRORS.BAD_STROKES);
  if (!Array.isArray(value) || value.length > MAX_STROKES) throw bad();
  let total = 0;
  const strokes = value.map((raw): Stroke => {
    const { color, width, points } = raw ?? {};
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) throw bad();
    if ([1, 3, 5].every((i) => parseInt(color.slice(i, i + 2), 16) >= 0xe8)) throw bad();
    if (typeof width !== "number" || !(width >= 4 && width <= 40)) throw bad();
    if (!Array.isArray(points) || points.length < 2 || points.length % 2) throw bad();
    total += points.length / 2;
    if (total > MAX_POINTS) throw bad();
    // 손가락이 종이 밖으로 조금 나갈 수 있다.
    if (!points.every((p) => typeof p === "number" && p >= -1080 && p <= 2160)) throw bad();
    return { color: color.toUpperCase(), width, points: points.map(Math.round) };
  });
  const visible = strokes.some((s) =>
    s.points.some((x, i) =>
      i % 2 === 0 && x >= 0 && x <= 1080 && s.points[i + 1] >= 0 && s.points[i + 1] <= 1080
    )
  );
  if (!visible) throw invalid(ERRORS.EMPTY_DRAWING, "EMPTY_DRAWING");
  return strokes;
}
