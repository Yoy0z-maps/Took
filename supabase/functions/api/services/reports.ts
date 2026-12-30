// 신고. 신고한 것은 신고한 사람에게 바로 가리고, 지울지는 운영자가 디스코드로 받은 링크에서 정한다.
import type { Db, Sql } from "../db.ts";
import { collapse, lengthOf } from "../domain/text.ts";
import { conflict, invalid, notFound } from "../errors.ts";
import { ERRORS, fill, koreanOnly, PUSH, REASONS } from "../i18n.ts";
import type { DrawingStore } from "../storage.ts";
import { removeAvatarFile } from "./avatars.ts";
import { eraseGameDrawing, eraseRelayWork } from "./erase.ts";
import { requireReviewer, type Reviewer, reviewLink } from "./gameReview.ts";
import { requireGameDrawing } from "./gameViews.ts";
import { requireProfile } from "./groups.ts";
import { authorOfPost } from "./posts.ts";
import { notify } from "./rounds.ts";
import { requireResult, requireTurnWork } from "./viewing.ts";

const KINDS = ["POST", "POST_COMMENT", "COMMENT", "TURN", "GAME", "PERSON"] as const;
type Kind = (typeof KINDS)[number];
type Reason = keyof typeof REASONS;
const MAX_NOTE = 200;
const MAX_LIST = 50;
const DAY = 86_400_000;

/** 볼 수 있는 것만 신고할 수 있다. 신고할 것을 만든 사람을 돌려준다. */
async function authorOf(db: Db, me: string, kind: Kind, id: string, now: Date): Promise<string> {
  if (kind === "POST") return await authorOfPost(db, me, id, now);
  if (kind === "TURN") return await requireTurnWork(db, me, id);
  if (kind === "GAME") return await requireGameDrawing(db, me, id);
  if (kind === "PERSON") {
    const [who] = await db`select 1 from profiles where id = ${id} and deleted_at is null`;
    if (!who) throw notFound();
    return id;
  }
  const [comment] = await db<{ user_id: string; place: string }[]>`
    select user_id, ${db(kind === "COMMENT" ? "round_id" : "post_id")} as place
    from ${db(kind === "COMMENT" ? "comments" : "post_comments")} where id = ${id}`;
  if (!comment) throw notFound();
  if (kind === "COMMENT") await requireResult(db, me, comment.place);
  else await authorOfPost(db, me, comment.place, now);
  return comment.user_id;
}

/** 같은 것을 다시 신고해도 하나만 남는다. */
export async function report(db: Db, me: string, input: Record<string, unknown>, now: Date) {
  await requireProfile(db, me);
  const kind = KINDS.find((k) => k === input.kind);
  const target = String(input.target_id ?? "").toLowerCase();
  const note = typeof input.note === "string" ? collapse(input.note) : "";
  if (
    !kind || !Object.hasOwn(REASONS, String(input.reason)) || !/^[0-9a-f-]{36}$/.test(target)
  ) throw invalid(ERRORS.BAD_REQUEST);
  if (lengthOf(note) > MAX_NOTE) throw invalid(fill(ERRORS.TEXT_LENGTH, { max: MAX_NOTE }));
  const author = await authorOf(db, me, kind, target, now);
  if (author === me) throw invalid(ERRORS.BAD_REQUEST);
  await db`
    insert into reports (reporter_id, kind, target_id, target_user_id, reason, note, created_at)
    values (${me}, ${kind}, ${target}, ${author}, ${String(input.reason)}, ${note}, ${now})
    on conflict do nothing`;
}

/** 새 신고가 있거나, 하루가 지나도록 처리하지 않은 신고가 있으면 알린다. 내용은 디스코드에 보내지 않는다. */
export async function announceReports(sql: Sql, reviewer: Reviewer, now: Date): Promise<boolean> {
  if (!reviewer.webhook || !reviewer.page) return false;
  const claimed = await sql<{ id: string }[]>`
    update reports set announced_at = ${now} where closed_at is null
      and (announced_at is null or announced_at <= ${new Date(now.getTime() - DAY)})
    returning id`;
  if (!claimed.length) return false;
  const [{ count }] = await sql<{ count: number }[]>`
    select count(distinct (kind, target_id))::int as count from reports where closed_at is null`;
  try {
    const link = await reviewLink(reviewer, reportsPage(reviewer), now);
    await reviewer.post(reviewer.webhook, {
      content: `🚨 확인할 신고가 ${count}개 있어요. 24시간 안에 처리해 주세요. ` +
        `[신고 페이지 열기](<${link}>)`,
      allowed_mentions: { parse: [] },
    });
  } catch (e) {
    // 다음 예약 작업에서 다시 보낸다.
    await sql`update reports set announced_at = null where id in ${sql(claimed.map((r) => r.id))}`;
    throw e;
  }
  return true;
}

/** 검수 페이지 옆에 있다. */
const reportsPage = (reviewer: Reviewer) => new URL("../reports/", reviewer.page).href;

interface Content {
  text: string | null;
  image_key: string | null;
  /** 아직 하고 있는 릴레이나 게임. 지우면 다음 사람이 이어 갈 수 없어 끝난 뒤에 지운다. */
  open: boolean;
}

/** 신고한 내용의 지금 모습. 스토리에 붙인 글자와 GIF는 그림 파일에 없어 글로 보여 준다. 이미 지워졌으면 null이다. */
async function contentOf(db: Db, kind: Kind, id: string): Promise<Content | null> {
  const [found] = kind === "POST"
    ? await db<Content[]>`
      select (select string_agg(coalesce(d ->> 'text', d ->> 'url'), E'\\n' order by n)
          from jsonb_array_elements(p.decorations) with ordinality as a (d, n)) as text,
        coalesce(p.image_key, s.image_key || '.png', g.image_key) as image_key,
        false as open
      from posts p left join submissions s on s.turn_id = p.turn_id
      left join game_submissions g on g.id = p.submission_id where p.id = ${id}`
    : kind === "TURN"
    ? await db<Content[]>`
      select s.body as text, s.image_key || '.png' as image_key, r.status = 'IN_PROGRESS' as open
      from submissions s join turns t on t.id = s.turn_id join rounds r on r.id = t.round_id
      where s.turn_id = ${id} and s.content_hash <> ''`
    : kind === "GAME"
    ? await db<Content[]>`
      select case when s.image_key is null then '4초 챌린지의 획' end as text, s.image_key,
        e.closed_at is null as open
      from game_submissions s join game_players p on p.id = s.player_id
      join game_sessions e on e.id = p.session_id where s.id = ${id} and s.content_hash <> ''`
    : kind === "PERSON"
    ? await db<Content[]>`
      select nickname as text, 'avatars/' || avatar_id || '.png' as image_key, false as open
      from profiles where id = ${id} and deleted_at is null`
    : await db<Content[]>`
      select body as text, null as image_key, false as open
      from ${db(kind === "COMMENT" ? "comments" : "post_comments")} where id = ${id}`;
  return found && (found.text !== null || found.image_key !== null) ? found : null;
}

async function close(db: Db, kind: Kind, target: string, outcome: "REMOVED" | "KEPT", now: Date) {
  await db`
    update reports set closed_at = ${now}, outcome = ${outcome}, note = ''
    where kind = ${kind} and target_id = ${target} and closed_at is null`;
}

/** 처리할 신고를 신고받은 것마다 묶는다. 그 사이에 지워진 것은 저절로 닫는다. */
export async function listReports(
  sql: Sql,
  reviewer: Reviewer,
  auth: string | undefined,
  now: Date,
) {
  await requireReviewer(reviewer, auth, now);
  const rows = await sql<
    {
      id: string;
      kind: Kind;
      target_id: string;
      user_id: string;
      nickname: string;
      created_at: Date;
      reasons: Reason[];
      notes: string[];
      removed_before: number;
    }[]
  >`
    select (array_agg(r.id order by r.created_at, r.id))[1] as id, r.kind, r.target_id, r.target_user_id as user_id, p.nickname,
      min(r.created_at) as created_at, array_agg(r.reason order by r.created_at) as reasons,
      array_remove(array_agg(r.note order by r.created_at), '') as notes,
      (select count(distinct (b.kind, b.target_id))::int from reports b
        where b.target_user_id = r.target_user_id and b.outcome = 'REMOVED') as removed_before
    from reports r join profiles p on p.id = r.target_user_id where r.closed_at is null
    group by r.kind, r.target_id, r.target_user_id, p.nickname
    order by min(r.created_at) limit ${MAX_LIST}`;
  const reports = [];
  for (const { target_id, reasons, ...row } of rows) {
    const content = await contentOf(sql, row.kind, target_id);
    if (!content) {
      await close(sql, row.kind, target_id, "REMOVED", now);
      continue;
    }
    reports.push({
      ...row,
      reasons: reasons.map((r) => REASONS[r].ko),
      text: content.text,
      has_image: content.image_key !== null,
      open: content.open,
    });
  }
  return { reports };
}

async function findReport(db: Db, id: string) {
  const [found] = await db<
    { kind: Kind; target_id: string; target_user_id: string; reason: Reason }[]
  >`select kind, target_id, target_user_id, reason from reports
    where id = ${id} and closed_at is null`;
  return found ?? null;
}

export async function reportImage(
  sql: Sql,
  reviewer: Reviewer,
  auth: string | undefined,
  id: string,
  now: Date,
): Promise<string> {
  await requireReviewer(reviewer, auth, now);
  const found = await findReport(sql, id);
  const content = found && await contentOf(sql, found.kind, found.target_id);
  if (!content?.image_key) throw notFound();
  return content.image_key;
}

/** 신고 하나를 처리한다. 같은 것을 신고한 다른 신고도 함께 닫는다. */
export async function settleReport(
  sql: Sql,
  store: DrawingStore,
  reviewer: Reviewer,
  auth: string | undefined,
  id: string,
  remove: unknown,
  now: Date,
) {
  await requireReviewer(reviewer, auth, now);
  if (typeof remove !== "boolean") throw invalid(ERRORS.BAD_REQUEST);
  const found = await findReport(sql, id);
  if (!found) return; // 다른 창에서 이미 처리했다
  const { kind, target_id, target_user_id, reason } = found;
  if (remove) {
    const content = await contentOf(sql, kind, target_id);
    if (content?.open) {
      throw conflict(
        "STILL_PLAYING",
        koreanOnly("아직 하고 있는 게임이에요. 끝난 뒤에 지울 수 있어요."),
      );
    }
    if (content) {
      await removeContent(sql, store, kind, target_id);
      await notify(sql, {
        key: `REMOVED:${kind}:${target_id}:${now.toISOString()}`,
        kind: "REMOVED",
        to: target_user_id,
        body: fill(PUSH[kind === "PERSON" ? "PROFILE_REMOVED" : "REMOVED"], {
          reason: REASONS[reason],
        }),
        data: { url: "took://notices" },
      }, now);
    }
  }
  await close(sql, kind, target_id, remove ? "REMOVED" : "KEPT", now);
}

/** 파일부터 지우므로, 중간에 실패해도 다시 누르면 마저 지워진다. 그룹의 그림은 마이 페이지에서도 지운다. */
async function removeContent(sql: Sql, store: DrawingStore, kind: Kind, id: string) {
  if (kind === "COMMENT") await sql`delete from comments where id = ${id}`;
  else if (kind === "POST_COMMENT") await sql`delete from post_comments where id = ${id}`;
  else if (kind === "PERSON") {
    const [{ old }] = await sql<{ old: string | null }[]>`
      with before as (select id, avatar_id from profiles where id = ${id} for update)
      update profiles p set avatar_id = null,
        nickname = 'Took-' || lpad(floor(random() * 10000)::text, 4, '0')
      from before where p.id = before.id returning before.avatar_id as old`;
    if (old) await removeAvatarFile(store, old);
  } else {
    const [post] = await sql<
      {
        id: string;
        image_key: string | null;
        turn_id: string | null;
        submission_id: string | null;
      }[]
    >`select id, image_key, turn_id, submission_id from posts
      where ${id} in (id, turn_id, submission_id)`;
    const turn = kind === "TURN" ? id : post?.turn_id;
    const drawing = kind === "GAME" ? id : post?.submission_id;
    if (post?.image_key) await store.remove(post.image_key);
    if (turn) await eraseRelayWork(sql, store, turn);
    if (drawing) await eraseGameDrawing(sql, store, drawing);
    if (post) await sql`delete from posts where id = ${post.id}`;
  }
}
