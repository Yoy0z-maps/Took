import type { Stroke } from '@/drawing/strokes';
import { t } from '@/i18n';
import type { Profile } from './api';
import { time } from './time';

export type GameMode = 'BATTLE' | 'CHALLENGE' | 'LIAR';

/** 툭AI를 쓸 수 없는 그룹에는 툭AI 이야기를 빼고 알려 준다. */
export const howToPlay = (mode: GameMode, ai: boolean) => t.modes[mode][ai ? 'how' : 'howNoAi'];

export type GameStatus = 'OPEN' | 'VOTING' | 'COMPLETED' | 'INCOMPLETE';

export interface TodayGame {
  mode: GameMode;
  reason: 'NEED_MEMBERS' | 'BEFORE_OPEN' | 'TOMORROW' | 'PREPARING' | null;
  session: {
    session_id: string;
    status: GameStatus;
    todo: 'DRAW' | 'VOTE' | null;
    done: number;
    players: number;
    next_at: string | null;
  } | null;
}
export interface TodayGames {
  enabled: GameMode[];
  ai_judge: boolean;
  /** 이 그룹의 지역에서 툭AI를 쓸 수 있는가. */
  ai_available: boolean;
  /** 다음에 게임이 열리는 시각. */
  opens_at: string;
  min_players: Record<GameMode, number>;
  games: TodayGame[];
}
export interface PastGame {
  session_id: string;
  mode: GameMode;
  round_date: string;
  keyword: string;
  status: GameStatus;
  liar_caught: boolean | null;
}
export interface GameEntry extends Profile {
  id: string;
  role: 'ARTIST' | 'CITIZEN' | 'LIAR';
  drawing_url: string | null;
  strokes: Stroke[] | null;
  /** 내가 신고하거나 차단해서 가렸다. */
  hidden?: boolean;
  mine: boolean;
  human: number;
  ai: number;
  total: number;
  winner: boolean;
  friends_choice: boolean;
  ai_pick: boolean;
}
export interface GameFeedback {
  kind: 'REPORT' | 'SHARE' | 'AI' | 'HINT';
  value: string;
}
export interface GameResult {
  entries: GameEntry[];
  liar_caught: boolean | null;
  ai: {
    state: 'WAITING' | 'DONE' | 'NO_CONSENT' | 'RESTING';
    score: number | null;
    comment: string | null;
  } | null;
}
export interface GameView {
  session_id: string;
  group_id: string;
  mode: GameMode;
  round_date: string;
  status: GameStatus;
  category: string;
  /** 라이어와 구경하는 사람에게는 끝날 때까지 오지 않는다. */
  keyword: string | null;
  liar_hint: string | null;
  submit_deadline: string;
  vote_deadline: string | null;
  draw_seconds: number;
  ai_judge: boolean;
  me: {
    role: GameEntry['role'];
    status: 'WAITING' | 'ACTIVE' | 'SUBMITTED' | 'SKIPPED';
    turn_deadline: string | null;
    started: boolean;
    draw_ms_left: number | null;
    drawing_url: string | null;
  } | null;
  players: (Profile & { status: 'WAITING' | 'ACTIVE' | 'SUBMITTED' | 'SKIPPED' })[];
  canvas: Stroke[] | null;
  ballot: {
    candidates: { id: string; drawing_url: string; mine: boolean }[];
    voted_for: string | null;
    voted: number;
    voters: number;
  } | null;
  result: GameResult | null;
  feedback: GameFeedback[];
}

/** 오늘의 게임 카드에 보여 줄 한 줄. */
export function gameStatus(game: TodayGame, minPlayers: number, opensAt: string): string {
  if (!game.session) {
    if (game.reason === 'NEED_MEMBERS') return t.today.needMembers(minPlayers);
    if (game.reason === 'BEFORE_OPEN' || game.reason === 'TOMORROW') return t.today.opens(time(opensAt));
    return t.today.preparing;
  }
  const { status, todo, done, players } = game.session;
  if (todo === 'DRAW') return game.mode === 'CHALLENGE' ? t.today.fourSeconds : t.today.drawNow(done, players);
  if (todo === 'VOTE') return t.today.vote;
  if (status === 'OPEN') return t.today.drawing(done, players);
  if (status === 'VOTING') return t.today.voting;
  return status === 'COMPLETED' ? t.today.done : t.today.failed;
}
