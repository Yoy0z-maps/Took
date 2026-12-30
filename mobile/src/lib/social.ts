import { useMemo } from 'react';
import type { CommentSource } from '@/components/Comments';
import { t } from '@/i18n';
import { api, type Profile } from './api';
import type { Decoration } from './decorations';
import type { GameMode } from './games';

/** 마이 페이지에 놓이는 그림 하나. 스토리와 친구가 그려 준 나도 같은 모양이다. */
export interface Post {
  id: string;
  kind: 'RELAY' | 'GAME' | 'STORY' | 'PORTRAIT';
  /** 게임에서 그린 그림이면 어떤 게임인지. */
  mode: GameMode | null;
  /** 내 그룹이 아직 하지 않은 제시어면 null이다. */
  prompt: string | null;
  user: Profile;
  drawn_by: { user_id: string; nickname: string } | null;
  image_url: string;
  /** 스토리에 붙인 것. 예전 서버는 주지 않는다. */
  decorations?: Decoration[];
  created_at: string;
  mine: boolean;
  /** 메인에도 보이는가. */
  shared: boolean;
  /** 내가 그룹 설정에서 이 그룹의 그림을 가려 두었는가. */
  group_hidden: boolean;
  likes: number;
  liked: boolean;
  comment_count: number;
  expires_at: string | null;
  highlighted: boolean;
  seen: boolean;
  /** 스토리를 본 사람의 수. 주인에게만 온다. */
  views: number | null;
}
export interface Posts {
  posts: Post[];
  more: boolean;
}
export interface PersonStories {
  user: Profile;
  seen: boolean;
  stories: Post[];
}
/** SENT: 내가 보낸 요청 / RECEIVED: 내가 받은 요청 / BLOCKED: 내가 차단한 사람 */
export type Relation = 'ME' | 'FRIENDS' | 'SENT' | 'RECEIVED' | 'BLOCKED' | 'NONE';
export interface PersonPage extends Profile {
  relation: Relation;
  friend_count: number;
  post_count: number;
  highlights: Post[];
  /** 내 페이지에만 온다. */
  mine: { portraits: number; requests: number; unread_notices: number } | null;
}
export interface Friends {
  code: string;
  friends: Profile[];
  received: Profile[];
  sent: Profile[];
}
export interface Notice {
  id: string;
  title: string;
  body: string;
  published_at: string;
}

/** 어디에서 그렸는지. */
export const madeIn = (post: Post) => (post.mode ? t.modes[post.mode].name : t.home.relay);

export const usePostComments = (id: string) =>
  useMemo<CommentSource>(
    () => ({
      load: () => api.postComments(id),
      add: (comment, text) => api.addPostComment(id, comment, text),
      remove: api.removePostComment,
      kind: 'POST_COMMENT',
    }),
    [id],
  );
