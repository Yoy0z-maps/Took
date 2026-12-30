// 마이 페이지, 메인, 스토리에 놓이는 그림. 누가 무엇을 볼 수 있는지는 모두 visibleTo가 정한다.
import type { Db, Sql } from "../db.ts";
import type { Decoration } from "../domain/decorations.ts";
import type { Drawing } from "../domain/drawing.ts";
import type { Mode } from "../domain/games.ts";
import { inLanguage, type Versions } from "../domain/versions.ts";
import { collapse, lengthOf } from "../domain/text.ts";
import { conflict, invalid, notFound } from "../errors.ts";
import { ERRORS, fill, type Language } from "../i18n.ts";
import type { DrawingStore } from "../storage.ts";
import { blockedByMe, blockedEitherWay, hasBlocked } from "./blocks.ts";
import { eraseGameDrawing, eraseRelayWork } from "./erase.ts";
import { requireCleanText } from "./filter.ts";
import { friendCount, friendIds, relationOf, requireFriend, tellPerson } from "./friends.ts";
import { requireProfile } from "./groups.ts";
import { reportedByMe } from "./hidden.ts";
import { unreadNotices } from "./notices.ts";
import type { Person } from "./viewing.ts";

const STORY_HOURS = 24;
const MAX_COMMENT = 200;
const MAX_COMMENTS = 500;
const MAX_LIST = 600;

type Kind = "RELAY" | "GAME" | "STORY" | "PORTRAIT";

interface Row extends Person {
  id: string;
  kind: Kind;
  created_at: Date;
  shared: boolean;
  group_hidden: boolean;
  expires_at: Date | null;
  highlighted_at: Date | null;
  decorations: Decoration[];
  drawn_by: string | null;
  drawn_by_name: string | null;
  mode: Mode | null;
  keyword: string | null;
  versions: Versions | null;
  spoiler: boolean;
  likes: number;
  liked: boolean;
  comment_count: number;
  seen: boolean;
  views: number;
}

/**
 * 주인과 친구가 본다. 친구가 그려 준 그림은 주인만 보고, 시간이 지난 스토리는 하이라이트만 남는다.
 * 차단하면 친구가 끊겨 서로의 그림을 볼 수 없고, 차단한 사람이 그려 준 그림도 보이지 않는다.
 */
const visibleTo = (db: Db, me: string, now: Date) =>
  db`(p.kind <> 'STORY' or p.highlighted_at is not null or p.expires_at > ${now})
    and p.id not in (${reportedByMe(db, me, "POST")})
    and (p.drawn_by is null or p.drawn_by not in (${blockedByMe(db, me)}))
    and (p.user_id = ${me} or (p.kind <> 'PORTRAIT' and p.user_id in (${friendIds(db, me)})))`;

/** 주인이 이 그룹의 그림을 메인에서 가렸는가. 그룹을 나간 뒤에도 그대로다. */
const groupHidden = (db: Db) =>
  db`exists (
    select 1 from group_members h
    where h.group_id = coalesce(r.group_id, e.group_id) and h.user_id = p.user_id
      and not h.on_home)`;

/** 내가 신고한 댓글은 가린다. 친구의 그림에는 내가 모르는 사람도 댓글을 단다. 차단한 사이에는 서로의 댓글이 보이지 않는다. */
const visibleComment = (db: Db, me: string) =>
  db`c.user_id not in (${blockedEitherWay(db, me)})
    and c.id not in (${reportedByMe(db, me, "POST_COMMENT")})`;

/** spoiler: 보는 사람의 그룹이 아직 끝내지 않은 제시어. 정답이 새지 않게 이름을 가린다. */
const select = (db: Db, me: string, where: unknown, tail: unknown) =>
  db<Row[]>`
    select p.id, p.kind, p.created_at, p.shared, p.expires_at, p.highlighted_at,
      p.decorations,
      p.user_id, u.nickname, u.avatar_id, p.drawn_by, d.nickname as drawn_by_name,
      ${groupHidden(db)} as group_hidden,
      e.mode, coalesce(r.prompt_text, e.keyword) as keyword,
      coalesce(r.versions, e.versions) as versions,
      p.user_id <> ${me} and r.id is not null and exists (
        select 1 from group_members m join groups g on g.id = m.group_id
        where m.user_id = ${me} and m.left_at is null and g.next_prompt_seq <= r.prompt_seq
      ) as spoiler,
      (select count(*)::int from post_likes l where l.post_id = p.id) as likes,
      exists (select 1 from post_likes l where l.post_id = p.id and l.user_id = ${me}) as liked,
      (select count(*)::int from post_comments c
        where c.post_id = p.id and ${visibleComment(db, me)}) as comment_count,
      exists (select 1 from story_views v where v.post_id = p.id and v.user_id = ${me}) as seen,
      (select count(*)::int from story_views v where v.post_id = p.id) as views
    from posts p join profiles u on u.id = p.user_id
    left join profiles d on d.id = p.drawn_by
    left join turns t on t.id = p.turn_id left join rounds r on r.id = t.round_id
    left join game_submissions s on s.id = p.submission_id
    left join game_players g on g.id = s.player_id left join game_sessions e on e.id = g.session_id
    where ${where as never} ${tail as never}`;

function view(row: Row, me: string, language: Language) {
  const mine = row.user_id === me;
  return {
    id: row.id,
    kind: row.kind,
    /** 게임에서 그렸으면 어떤 게임인지. 릴레이면 null이다. */
    mode: row.mode,
    prompt: row.keyword && !row.spoiler
      ? inLanguage({ keyword: row.keyword }, row.versions ?? {}, language).keyword
      : null,
    user: { user_id: row.user_id, nickname: row.nickname, avatar_id: row.avatar_id },
    drawn_by: row.drawn_by ? { user_id: row.drawn_by, nickname: row.drawn_by_name! } : null,
    image_url: `/api/v1/posts/${row.id}/image`,
    decorations: row.decorations,
    created_at: row.created_at,
    mine,
    shared: row.shared,
    /** 그룹 설정에서 가려 두었는지는 주인에게만 알려 준다. */
    group_hidden: mine && row.group_hidden,
    likes: row.likes,
    liked: row.liked,
    comment_count: row.comment_count,
    expires_at: row.expires_at,
    highlighted: row.highlighted_at !== null,
    seen: mine || row.seen,
    /** 몇 명이 봤는지는 주인에게만 알려 준다. */
    views: mine ? row.views : null,
  };
}

/** 앱이 더 볼 때마다 limit을 늘려 부른다. 하나 더 읽어 보고 더 있는지 알려 준다. */
async function page(
  db: Db,
  me: string,
  language: Language,
  where: unknown,
  order: unknown,
  limit: number,
) {
  const count = Math.min(Math.max(Math.trunc(limit) || 30, 1), MAX_LIST);
  const rows = await select(db, me, where, db`order by ${order as never} limit ${count + 1}`);
  return {
    posts: rows.slice(0, count).map((r) => view(r, me, language)),
    more: rows.length > count && count < MAX_LIST,
  };
}

/** 메인. 나와 친구들의 그림. 주인이 그림이나 그룹에서 꺼 둔 것은 빠진다. */
export const feed = (db: Db, me: string, now: Date, language: Language, limit: number) =>
  page(
    db,
    me,
    language,
    db`p.kind in ('RELAY', 'GAME') and p.shared and not ${groupHidden(db)}
      and ${visibleTo(db, me, now)}`,
    db`p.created_at desc, p.id`,
    limit,
  );

/** 한 사람의 페이지에 놓인 그림. */
export const postsOf = (
  db: Db,
  me: string,
  owner: string,
  now: Date,
  language: Language,
  limit: number,
) =>
  page(
    db,
    me,
    language,
    db`p.user_id = ${owner} and p.kind in ('RELAY', 'GAME') and ${visibleTo(db, me, now)}`,
    db`p.created_at desc, p.id`,
    limit,
  );

/** 친구가 그려 준 나. 나만 본다. */
export const portraits = (db: Db, me: string, now: Date, language: Language, limit: number) =>
  page(
    db,
    me,
    language,
    db`p.user_id = ${me} and p.kind = 'PORTRAIT' and ${visibleTo(db, me, now)}`,
    db`p.created_at desc, p.id`,
    limit,
  );

/** 페이지의 머리. 친구가 아니면 이름과 친구 수만 보인다. */
export async function person(db: Db, me: string, owner: string, now: Date, language: Language) {
  const [who] = await db<Person[]>`
    select id as user_id, nickname, avatar_id from profiles
    where id = ${owner} and deleted_at is null`;
  if (!who || await hasBlocked(db, owner, me)) throw notFound();
  const relation = await relationOf(db, me, owner);
  const highlights = await select(
    db,
    me,
    db`p.user_id = ${owner} and p.highlighted_at is not null and ${visibleTo(db, me, now)}`,
    db`order by p.created_at, p.id`,
  );
  const [count] = await db<{ posts: number; portraits: number; requests: number }[]>`
    select (select count(*)::int from posts where user_id = ${owner} and kind in ('RELAY', 'GAME'))
        as posts,
      (select count(*)::int from posts p where p.user_id = ${owner} and p.kind = 'PORTRAIT'
        and ${visibleTo(db, me, now)}) as portraits,
      (select count(*)::int from friendships
        where ${owner} in (user_a, user_b) and requested_by <> ${owner} and accepted_at is null)
        as requests`;
  return {
    ...who,
    relation,
    friend_count: await friendCount(db, owner),
    post_count: count.posts,
    highlights: highlights.map((r) => view(r, me, language)),
    mine: relation === "ME"
      ? {
        portraits: count.portraits,
        requests: count.requests,
        unread_notices: await unreadNotices(db, me, now),
      }
      : null,
  };
}

async function visible(db: Db, me: string, id: string, now: Date): Promise<Row> {
  const [row] = await select(db, me, db`p.id = ${id} and ${visibleTo(db, me, now)}`, db``);
  if (!row) throw notFound();
  return row;
}

export const post = async (db: Db, me: string, id: string, now: Date, language: Language) =>
  view(await visible(db, me, id, now), me, language);

/** 볼 수 있는 그림을 그린 사람. */
export async function authorOfPost(db: Db, me: string, id: string, now: Date): Promise<string> {
  const { user_id, drawn_by } = await visible(db, me, id, now);
  return drawn_by ?? user_id;
}

export async function imageKey(db: Db, me: string, id: string, now: Date): Promise<string> {
  const [row] = await db<{ key: string | null }[]>`
    select coalesce(p.image_key, s.image_key || '.png', g.image_key) as key
    from posts p left join submissions s on s.turn_id = p.turn_id
    left join game_submissions g on g.id = p.submission_id
    where p.id = ${id} and ${visibleTo(db, me, now)}`;
  if (!row?.key) throw notFound();
  return row.key;
}

async function requireMine(db: Db, me: string, id: string, now: Date): Promise<Row> {
  const row = await visible(db, me, id, now);
  if (row.user_id !== me) throw notFound();
  return row;
}

/** 이 그림을 메인에도 보일지 정한다. */
export async function share(db: Db, me: string, id: string, on: unknown, now: Date) {
  const { kind } = await requireMine(db, me, id, now);
  if (typeof on !== "boolean" || (kind !== "RELAY" && kind !== "GAME")) {
    throw invalid(ERRORS.BAD_REQUEST);
  }
  await db`update posts set shared = ${on} where id = ${id}`;
}

/** 스토리를 하이라이트로 남기거나 내린다. 24시간이 지난 스토리는 내리면 사라진다. */
export async function highlight(db: Db, me: string, id: string, on: unknown, now: Date) {
  const { kind } = await requireMine(db, me, id, now);
  if (typeof on !== "boolean" || kind !== "STORY") throw invalid(ERRORS.BAD_REQUEST);
  await db`
    update posts set highlighted_at = ${on ? db`coalesce(highlighted_at, ${now})` : null}
    where id = ${id}`;
}

const requireCleanDecorations = (decorations: Decoration[]) =>
  decorations.forEach((d) => d.kind === "TEXT" && requireCleanText(d.text));

/** 스토리나 하이라이트에 붙인 것을 통째로 바꾼다. */
export async function decorate(
  db: Db,
  me: string,
  id: string,
  decorations: Decoration[],
  now: Date,
) {
  const { kind } = await requireMine(db, me, id, now);
  if (kind !== "STORY") throw invalid(ERRORS.BAD_REQUEST);
  requireCleanDecorations(decorations);
  await db`update posts set decorations = ${db.json(decorations as never)} where id = ${id}`;
}

export async function like(db: Db, me: string, id: string, on: boolean, now: Date) {
  await visible(db, me, id, now);
  if (on) {
    await db`
      insert into post_likes (post_id, user_id, created_at) values (${id}, ${me}, ${now})
      on conflict do nothing`;
  } else await db`delete from post_likes where post_id = ${id} and user_id = ${me}`;
}

export async function listComments(db: Db, me: string, id: string, now: Date) {
  await visible(db, me, id, now);
  return [
    ...await db`
      select c.id, c.user_id, u.nickname, u.avatar_id, c.body, c.created_at
      from post_comments c join profiles u on u.id = c.user_id
      where c.post_id = ${id} and ${visibleComment(db, me)} order by c.created_at, c.id`,
  ];
}

export async function addComment(
  db: Db,
  me: string,
  id: string,
  commentId: string,
  value: unknown,
  now: Date,
) {
  const { comment_count } = await visible(db, me, id, now);
  const body = typeof value === "string" ? collapse(value) : "";
  if (!body || lengthOf(body) > MAX_COMMENT) {
    throw invalid(fill(ERRORS.TEXT_LENGTH, { max: MAX_COMMENT }));
  }
  requireCleanText(body);
  if (comment_count >= MAX_COMMENTS) throw conflict("TOO_MANY_COMMENTS", ERRORS.TOO_MANY_COMMENTS);
  await db`
    insert into post_comments (id, post_id, user_id, body, created_at)
    values (${commentId}, ${id}, ${me}, ${body}, ${now}) on conflict (id) do nothing`;
}

/** 내가 쓴 댓글과, 내 그림에 달린 댓글을 지운다. */
export async function removeComment(db: Db, me: string, commentId: string) {
  const removed = await db`
    delete from post_comments c using posts p
    where c.id = ${commentId} and p.id = c.post_id and ${me} in (c.user_id, p.user_id)
    returning c.id`;
  if (!removed.length) throw notFound();
}

/** 앱이 만든 ID로 그림을 한 번만 저장한다. 다시 보낸 것이면 false. */
async function keep(
  db: Db,
  store: DrawingStore,
  drawing: Drawing,
  post: {
    id: string;
    user_id: string;
    kind: Kind;
    drawn_by?: string;
    expires_at?: Date;
    decorations?: Decoration[];
  },
  now: Date,
): Promise<boolean> {
  // 파일 이름은 서버가 정해, 남의 그림 ID를 알아도 그 파일을 덮어쓸 수 없다.
  const image_key = `${post.kind.toLowerCase()}s/${crypto.randomUUID()}.png`;
  const [taken] = await db`select 1 from posts where id = ${post.id}`;
  if (taken) return false;
  await store.put(image_key, drawing.original);
  const added = await db`
    insert into posts ${
    db({
      ...post,
      decorations: db.json((post.decorations ?? []) as never),
      image_key,
      created_at: now,
    })
  }
    on conflict (id) do nothing returning id`;
  if (!added.length) await store.remove(image_key);
  return added.length > 0;
}

export async function addStory(
  db: Db,
  store: DrawingStore,
  me: string,
  id: string,
  drawing: Drawing,
  decorations: Decoration[],
  now: Date,
) {
  await requireProfile(db, me);
  requireCleanDecorations(decorations);
  const expires_at = new Date(now.getTime() + STORY_HOURS * 3_600_000);
  const story = { id, user_id: me, kind: "STORY" as const, expires_at, decorations };
  await keep(db, store, drawing, story, now);
}

/** 친구를 그려 보낸다. 받은 친구만 볼 수 있다. */
export async function addPortrait(
  db: Db,
  store: DrawingStore,
  me: string,
  friend: string,
  id: string,
  drawing: Drawing,
  now: Date,
) {
  await requireFriend(db, me, friend);
  const added = await keep(
    db,
    store,
    drawing,
    { id, user_id: friend, kind: "PORTRAIT", drawn_by: me },
    now,
  );
  if (added) await tellPerson(db, me, friend, "PORTRAIT", id, now);
}

export async function markSeen(db: Db, me: string, id: string, now: Date) {
  const { user_id, kind } = await visible(db, me, id, now);
  if (user_id === me || kind !== "STORY") return;
  await db`
    insert into story_views (post_id, user_id, created_at) values (${id}, ${me}, ${now})
    on conflict do nothing`;
}

/** 지금 볼 수 있는 스토리를 사람마다 묶는다. 내 것, 아직 안 본 친구, 다 본 친구 순서다. */
export async function stories(db: Db, me: string, now: Date, language: Language) {
  const rows = await select(
    db,
    me,
    db`p.kind = 'STORY' and p.expires_at > ${now} and ${visibleTo(db, me, now)}`,
    db`order by p.created_at, p.id`,
  );
  const byPerson = Map.groupBy(rows, (r) => r.user_id);
  const rank = (g: { user: Person; seen: boolean }) => g.user.user_id === me ? 0 : g.seen ? 2 : 1;
  return [...byPerson.values()].map((all) => {
    const items = all.map((r) => view(r, me, language));
    return { user: items[0].user, seen: items.every((s) => s.seen), stories: items };
  }).sort((a, b) =>
    rank(a) - rank(b) ||
    b.stories.at(-1)!.created_at.getTime() - a.stories.at(-1)!.created_at.getTime()
  );
}

/** 내 페이지의 그림을 지운다. everywhere면 그룹의 기록에서도 지운다. 되돌릴 수 없다. */
export async function removePost(
  sql: Sql,
  store: DrawingStore,
  me: string,
  id: string,
  everywhere: boolean,
  now: Date,
) {
  await requireMine(sql, me, id, now);
  const [{ image_key, turn_id, submission_id }] = await sql<
    { image_key: string | null; turn_id: string | null; submission_id: string | null }[]
  >`select image_key, turn_id, submission_id from posts where id = ${id}`;
  if (image_key) await store.remove(image_key);
  // 그룹의 그림을 지우다 실패하면 다시 지울 수 있도록 게시물은 마지막에 지운다.
  if (everywhere && turn_id) await eraseRelayWork(sql, store, turn_id);
  if (everywhere && submission_id) await eraseGameDrawing(sql, store, submission_id);
  await sql`delete from posts where id = ${id}`;
}

/**
 * 하이라이트로 남기지 않은 지난해 스토리를 파일까지 지운다. 해는 한국 시간으로 바뀐다.
 * 24시간이 지난 올해 스토리는 아무에게도 보이지 않고 서버에만 남는다.
 */
export async function clearStories(sql: Sql, store: DrawingStore, now: Date): Promise<number> {
  const rows = await sql<{ id: string; image_key: string }[]>`
    select id, image_key from posts
    where kind = 'STORY' and highlighted_at is null and expires_at <= ${now}
      and created_at < date_trunc('year', ${now}::timestamptz, 'Asia/Seoul')
    limit 200`;
  return await erasePosts(sql, store, rows);
}

/** 이 사람이 올린 그림, 받은 그림, 친구에게 그려 준 그림을 모두 지운다. */
export async function eraseAllPosts(sql: Sql, store: DrawingStore, userId: string) {
  const rows = await sql<{ id: string; image_key: string | null }[]>`
    select id, image_key from posts where ${userId} in (user_id, drawn_by)`;
  await erasePosts(sql, store, rows);
}

async function erasePosts(
  sql: Sql,
  store: DrawingStore,
  rows: Iterable<{ id: string; image_key: string | null }>,
) {
  let count = 0;
  for (const { id, image_key } of rows) {
    if (image_key) await store.remove(image_key);
    await sql`delete from posts where id = ${id}`;
    count++;
  }
  return count;
}
