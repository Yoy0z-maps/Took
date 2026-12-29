import type { Stroke } from '@/drawing/strokes';
import type { Profile } from './api';

export type GameMode = 'BATTLE' | 'CHALLENGE' | 'LIAR';

export const GAMES: Record<GameMode, { name: string; short: string; how: string }> = {
  BATTLE: {
    name: '그림 대결',
    short: '같은 제시어를 60\u2060초 동안 그리고 투표해요.',
    how: '모두 같은 제시어를 60\u2060초 동안 그려요. 누가 그렸는지 모르는 채로 투표하고, 툭AI도 한 표를 던져요.',
  },
  CHALLENGE: {
    name: '4초 챌린지',
    short: '한 사람이 4\u2060초씩, 그림 하나를 함께 그려요.',
    how: '앞 친구의 그림에 딱 4\u2060초 동안 이어 그려요. 앞 그림은 지울 수 없어요. 다 그리면 툭AI가 점수를 매겨요.',
  },
  LIAR: {
    name: '라이어 게임',
    short: '한 명만 제시어를 몰라요. 그림을 보고 찾아요.',
    how: '라이어는 제시어 대신 애매한 힌트만 받아요. 모두 60\u2060초 동안 그리고, 그림만 보고 라이어를 찾아요. 글자는 쓰지 않아요.',
  },
};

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
export function gameStatus(game: TodayGame, minPlayers: number): string {
  if (!game.session) {
    return {
      NEED_MEMBERS: `${minPlayers}명부터 할 수 있어요`,
      BEFORE_OPEN: '오늘 오전 9시에 열려요',
      TOMORROW: '내일 오전 9시에 열려요',
      PREPARING: '제시어를 준비하고 있어요',
    }[game.reason ?? 'PREPARING'];
  }
  const { status, todo, done, players } = game.session;
  if (todo === 'DRAW') return game.mode === 'CHALLENGE' ? '네 차례야! 딱 4초' : `지금 그릴 수 있어요 · ${done}/${players}명 완료`;
  if (todo === 'VOTE') return '그림이 다 모였어요. 투표해 주세요!';
  if (status === 'OPEN') return `친구들이 그리는 중 · ${done}/${players}명 완료`;
  if (status === 'VOTING') return '친구들이 투표하는 중';
  return status === 'COMPLETED' ? '결과가 나왔어요!' : '오늘은 완성하지 못했어요';
}

/** "2026-12-29" → "12월 29일" */
export const dayLabel = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;
