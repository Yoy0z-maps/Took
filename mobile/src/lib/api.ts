import { fetch } from 'expo/fetch';
import { File, Paths } from 'expo-file-system';
import type { Stroke } from '@/drawing/strokes';
import { language, t, timeZone } from '@/i18n';
import type { WidgetResponse } from '@/widget/content';
import type { Decoration } from './decorations';
import type { GameFeedback, GameMode, GameView, PastGame, TodayGames } from './games';
import type { Friends, Notice, PersonPage, PersonStories, Post, Posts, Relation } from './social';
import { supabase, SUPABASE_URL } from './supabase';

/** HINT와 DESCRIBE는 예전 릴레이의 기록에만 남아 있다. */
export type Role = 'HINT' | 'DRAW' | 'DESCRIBE' | 'GUESS';
export interface Profile {
  user_id: string;
  nickname: string;
  avatar_id: string | null;
}
/** 내 계정. 예전 서버는 동의 항목을 주지 않으므로 없을 수 있다. */
export interface Me extends Profile {
  terms_agreed?: boolean;
  terms_version?: number;
  /** 내 그림을 툭AI(OpenAI)에게 보여 줘도 되는가. */
  ai_consent?: boolean;
  /** 툭AI로 무엇을 보내는지 지금 안내를 봐야 한다. 동의를 거둔 사람은 false다. */
  ai_notice_due?: boolean;
  /** 부적절한 그림을 거르려고 그림을 보낸다는 지금 안내를 봐야 한다. 예전 서버는 주지 않는다. */
  filter_notice_due?: boolean;
}
/** 그림을 OpenAI로 보낸다는 안내를 보여 줘야 하는가. */
export const aiNoticeDue = (me: Me) => me.filter_notice_due ?? me.ai_notice_due ?? me.ai_consent === false;
export interface MyDrawing {
  drawing_url: string;
  prompt: string;
}
export interface Group {
  id: string;
  name: string;
  owner_id: string;
  join_code: string;
  current_prompt_seq: number;
  next_open_at: string | null;
  /** 만든 날을 1일째로 센다. */
  day: number;
  active: Profile | null;
  members: Profile[];
  /** 내가 이 그룹의 알림을 받는가. 예전 서버는 주지 않는다. */
  notify?: boolean;
  /** 이 그룹에서 그린 내 그림을 메인에도 보이는가. */
  on_home?: boolean;
  /** 그룹 목록에서만 온다. 지금 내가 할 수 있는 게임의 수. */
  games_to_do?: number;
}
export interface Step extends Profile {
  position: number;
  status: 'WAITING' | 'ACTIVE' | 'SUBMITTED' | 'SKIPPED';
  /** 불참해서 내일까지 쉬는 중. */
  resting: boolean;
}
export interface Round {
  round_id: string;
  prompt_seq: number;
  /** 차례에서 제시어를 본 사람에게만 온다. */
  prompt: string | null;
  opened_at: string;
  steps: Step[];
  my_turn: {
    turn_id: string;
    role: Role;
    status: 'WAITING' | 'ACTIVE' | 'SUBMITTED' | 'SKIPPED' | 'REMOVED';
  } | null;
  nudge_available_at: string | null;
}
export interface TurnInput {
  role: Role;
  kind: 'PROMPT' | 'TEXT' | 'DRAWING';
  text: string | null;
  drawing_url: string | null;
  /** 신고할 때 쓰는 앞 그림의 ID. 예전 서버는 주지 않는다. */
  drawing_id?: string | null;
}
export interface Submitted {
  round_id: string;
  round_status: 'IN_PROGRESS' | 'COMPLETED';
}
export interface PastRound {
  round_id: string;
  prompt_seq: number;
  prompt: string;
  guessed_correctly: boolean;
  /** 똑같지는 않지만 툭AI가 정답으로 인정했다. */
  guess_close?: boolean;
  closed_at: string;
  comment_count: number;
}
export interface Comment extends Profile {
  id: string;
  body: string;
  created_at: string;
}
/** 무엇을 신고하는가. TURN: 릴레이의 그림이나 글 / GAME: 게임의 그림 / PERSON: 닉네임과 프로필 사진 */
export interface Report {
  kind: 'POST' | 'POST_COMMENT' | 'COMMENT' | 'TURN' | 'GAME' | 'PERSON';
  target_id: string;
  reason: 'SEXUAL' | 'VIOLENCE' | 'ABUSE' | 'SPAM' | 'OTHER';
  note: string;
}
export interface Result extends Omit<PastRound, 'comment_count'> {
  /** 예전 서버는 좋아요를 주지 않는다. */
  like_count?: number;
  liked?: boolean;
  steps: {
    nickname: string;
    role: Role;
    text: string | null;
    drawing_url: string | null;
    /** 예전 서버는 아래 셋을 주지 않는다. */
    turn_id?: string;
    user_id?: string;
    reportable?: boolean;
  }[];
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** 서버가 주는 /api/v1/... 주소를 전체 주소로 바꾼다. */
export const fullUrl = (path: string) => `${SUPABASE_URL}/functions/v1${path}`;

async function send(method: string, path: string, body?: object, key?: string) {
  const { data } = await supabase.auth.getSession();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${data.session?.access_token ?? ''}`,
    'X-Took-Language': language,
    // 그림 검사(OpenAI)를 쓸 수 없는 지역이면 서버가 그림을 보내지 않는다.
    'X-Took-Time-Zone': timeZone() ?? '',
  };
  const form = body instanceof FormData;
  if (body && !form) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  let response;
  try {
    response = await fetch(fullUrl(path), {
      method,
      headers,
      body: form ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError('OFFLINE', t.common.noInternet);
  }
  if (response.ok) return response;
  const failure = await response.json().catch(() => null);
  throw new ApiError(
    failure?.error?.code ?? 'UNKNOWN',
    failure?.error?.message ?? t.common.tryLater,
  );
}

function pngForm(name: string, png: Uint8Array): FormData {
  const file = new File(Paths.cache, `${name}.png`);
  file.create({ overwrite: true });
  file.write(png);
  const form = new FormData();
  form.append('file', file as unknown as Blob);
  return form;
}

async function json<T>(method: string, path: string, body?: object, key?: string): Promise<T> {
  return (await send(method, `/api/v1${path}`, body, key)).json();
}

export const api = {
  me: () => json<Me>('GET', '/me'),
  saveNickname: (nickname: string) => json<Me>('PUT', '/me', { nickname }),
  saveConsent: (consent: { terms_version?: number; ai?: true; ai_notice?: number }) => json<Me>('PUT', '/me/consent', consent),
  deleteAccount: (apple_code?: string) => json<{ apple_revoked: boolean }>('POST', '/me/delete', { apple_code }),
  saveDevice: async (token: string) => {
    await send('PUT', '/api/v1/me/device', { token });
  },
  removeDevice: async (token: string) => {
    await send('DELETE', '/api/v1/me/device', { token });
  },
  groups: () => json<Group[]>('GET', '/groups'),
  createGroup: (name: string) => json<Group>('POST', '/groups', { name, time_zone: timeZone() }),
  joinGroup: (code: string) => json<Group>('POST', '/groups/join', { code }),
  group: (id: string) => json<Group>('GET', `/groups/${id}`),
  saveOnHome: (id: string, on: boolean) => json<Group>('PUT', `/groups/${id}/home`, { on }),
  saveNotify: (id: string, on: boolean) => json<Group>('PUT', `/groups/${id}/notify`, { on }),
  removeMember: async (id: string, userId: string) => {
    await send('DELETE', `/api/v1/groups/${id}/members/${userId}`);
  },
  currentRound: (id: string) => json<Round | null>('GET', `/groups/${id}/rounds/current`),
  history: (id: string) => json<PastRound[]>('GET', `/groups/${id}/rounds`),
  nudge: (id: string) => json<{ next_available_at: string }>('POST', `/groups/${id}/nudge`),
  sitOut: (id: string) => json<{ rest_until: string | null }>('POST', `/groups/${id}/sit-out`),
  rotateCode: (id: string) => json<Group>('POST', `/groups/${id}/join-code`),
  setLike: async (roundId: string, on: boolean) => {
    await send(on ? 'PUT' : 'DELETE', `/api/v1/rounds/${roundId}/like`);
  },
  comments: (roundId: string) => json<Comment[]>('GET', `/rounds/${roundId}/comments`),
  addComment: async (roundId: string, id: string, text: string) => {
    await send('PUT', `/api/v1/rounds/${roundId}/comments/${id}`, { text });
  },
  removeComment: async (id: string) => {
    await send('DELETE', `/api/v1/comments/${id}`);
  },
  widget: (id: string) => json<WidgetResponse>('GET', `/groups/${id}/widget`),
  result: (roundId: string) => json<Result>('GET', `/rounds/${roundId}/result`),
  turnInput: (turnId: string) => json<TurnInput>('GET', `/turns/${turnId}/input`),
  // 차례마다 한 번만 낼 수 있으므로 차례 ID를 중복 방지 키로 쓴다. 다시 보내도 한 번만 반영된다.
  submitText: (turnId: string, text: string) =>
    json<Submitted>('POST', `/turns/${turnId}/text`, { text }, turnId),
  submitDrawing: (turnId: string, png: Uint8Array) =>
    json<Submitted>('POST', `/turns/${turnId}/drawing`, pngForm(`turn-${turnId}`, png), turnId),
  saveAvatar: (png: Uint8Array) => json<Me>('PUT', '/me/avatar', pngForm('avatar', png)),
  removeAvatar: () => json<Me>('DELETE', '/me/avatar'),
  myDrawings: () => json<MyDrawing[]>('GET', '/me/drawings'),
  games: (groupId: string) => json<TodayGames>('GET', `/groups/${groupId}/games`),
  saveGames: (groupId: string, games: GameMode[], ai_judge: boolean) =>
    json<TodayGames>('PUT', `/groups/${groupId}/games`, { games, ai_judge }),
  pastGames: (groupId: string) => json<PastGame[]>('GET', `/groups/${groupId}/games/history`),
  game: (id: string) => json<GameView>('GET', `/games/${id}`),
  startGame: (id: string) => json<{ draw_ms_left: number }>('POST', `/games/${id}/start`),
  // 한 사람이 한 번만 낼 수 있어, 같은 그림을 다시 보내도 한 번만 반영된다.
  submitGameDrawing: (id: string, png: Uint8Array) =>
    json<GameView>('POST', `/games/${id}/drawing`, pngForm(`game-${id}`, png)),
  submitGameStrokes: (id: string, strokes: Stroke[]) =>
    json<GameView>('POST', `/games/${id}/strokes`, { strokes }),
  skipGame: (id: string) => json<GameView>('POST', `/games/${id}/skip`),
  voteGame: (id: string, candidate: string) => json<GameView>('POST', `/games/${id}/vote`, { candidate }),
  sendGameFeedback: async (id: string, kind: GameFeedback['kind'], value: string) => {
    await send('POST', `/api/v1/games/${id}/feedback`, { kind, value });
  },
  friends: () => json<Friends>('GET', '/friends'),
  requestByCode: (code: string) => json<{ user_id: string; relation: Relation }>('POST', '/friends', { code }),
  /** 요청을 보낸다. 상대가 먼저 보냈으면 바로 친구가 된다. */
  befriend: (id: string) => json<{ relation: Relation }>('PUT', `/friends/${id}`),
  /** 친구를 끊거나 요청을 거절하거나 거둔다. */
  unfriend: async (id: string) => {
    await send('DELETE', `/api/v1/friends/${id}`);
  },
  report: async (report: Report) => {
    await send('POST', '/api/v1/reports', report);
  },
  blocks: () => json<Profile[]>('GET', '/blocks'),
  block: async (id: string) => {
    await send('PUT', `/api/v1/blocks/${id}`);
  },
  unblock: async (id: string) => {
    await send('DELETE', `/api/v1/blocks/${id}`);
  },
  feed: (limit: number) => json<Posts>('GET', `/feed?limit=${limit}`),
  person: (id: string) => json<PersonPage>('GET', `/people/${id}`),
  postsOf: (id: string, limit: number) => json<Posts>('GET', `/people/${id}/posts?limit=${limit}`),
  portraits: (limit: number) => json<Posts>('GET', `/me/portraits?limit=${limit}`),
  // 그림의 ID는 앱이 만든다. 다시 보내도 하나만 남는다.
  addPortrait: async (friend: string, id: string, png: Uint8Array) => {
    await send('PUT', `/api/v1/people/${friend}/portraits/${id}`, pngForm(`portrait-${id}`, png));
  },
  stories: () => json<PersonStories[]>('GET', '/stories'),
  addStory: async (id: string, png: Uint8Array, decorations: Decoration[]) => {
    const form = pngForm(`story-${id}`, png);
    if (decorations.length) form.append('decorations', JSON.stringify(decorations));
    await send('PUT', `/api/v1/stories/${id}`, form);
  },
  decorate: async (id: string, decorations: Decoration[]) => {
    await send('PUT', `/api/v1/posts/${id}/decorations`, { decorations });
  },
  post: (id: string) => json<Post>('GET', `/posts/${id}`),
  markSeen: async (id: string) => {
    await send('PUT', `/api/v1/posts/${id}/seen`);
  },
  sharePost: (id: string, on: boolean) => json<Post>('PUT', `/posts/${id}/share`, { on }),
  highlight: async (id: string, on: boolean) => {
    await send('PUT', `/api/v1/posts/${id}/highlight`, { on });
  },
  likePost: (id: string, on: boolean) => json<Post>(on ? 'PUT' : 'DELETE', `/posts/${id}/like`),
  removePost: async (id: string, everywhere = false) => {
    await send('DELETE', `/api/v1/posts/${id}${everywhere ? '?everywhere=1' : ''}`);
  },
  postComments: (id: string) => json<Comment[]>('GET', `/posts/${id}/comments`),
  addPostComment: async (id: string, comment: string, text: string) => {
    await send('PUT', `/api/v1/posts/${id}/comments/${comment}`, { text });
  },
  removePostComment: async (id: string) => {
    await send('DELETE', `/api/v1/post-comments/${id}`);
  },
  notices: () => json<Notice[]>('GET', '/notices'),
  seeNotices: async () => {
    await send('PUT', '/api/v1/notices/seen');
  },
  image: async (path: string) => (await send('GET', path)).bytes(),
};
