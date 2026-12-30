// 계정 삭제. 바로 익명으로 바꾸고, 남이 이어 그리는 중인 그림만 그 게임이 끝난 뒤에 지운다.
import type { Db, Round, Sql } from "../db.ts";
import { GONE_NAME } from "../i18n.ts";
import type { DrawingStore } from "../storage.ts";
import { lockGroup } from "./access.ts";
import { removeAvatarFile } from "./avatars.ts";
import { eraseGameDrawing, eraseRelayWork } from "./erase.ts";
import { removeMember } from "./groups.ts";
import { eraseAllPosts } from "./posts.ts";
import { cancelRound } from "./rounds.ts";

/** 이만큼 지나도 끝나지 않는 릴레이는 멈추고 그림을 지운다. 개인정보처리방침의 30일보다 짧아야 한다. */
const MAX_WAIT = 14 * 86_400_000;

/** 로그인 계정을 지운다. 이미 없으면 그대로 성공해야 한다. */
export type DeleteLogin = (userId: string) => Promise<void>;

export async function deleteAccount(
  sql: Sql,
  store: DrawingStore,
  deleteLogin: DeleteLogin,
  userId: string,
  now: Date,
) {
  const avatarId = await sql.begin(async (tx) => {
    // 그룹 잠금의 순서를 맞춰 동시에 삭제해도 서로 기다리지 않게 한다.
    const groups = await tx<{ group_id: string }[]>`
      select group_id from group_members where user_id = ${userId} and left_at is null
      order by group_id`;
    for (const { group_id } of groups) await removeMember(tx, userId, group_id, userId, now);
    await tx`delete from device_tokens where user_id = ${userId}`;
    await tx`delete from comments where user_id = ${userId}`;
    await tx`delete from round_likes where user_id = ${userId}`;
    await tx`delete from nudges where sender_id = ${userId}`;
    await tx`delete from friendships where ${userId} in (user_a, user_b)`;
    await tx`delete from reports where ${userId} in (reporter_id, target_user_id)`;
    await tx`delete from blocks where ${userId} in (blocker_id, blocked_id)`;
    await tx`delete from post_likes where user_id = ${userId}`;
    await tx`delete from post_comments where user_id = ${userId}`;
    await tx`delete from story_views where user_id = ${userId}`;
    await tx`delete from game_feedback where user_id = ${userId}`;
    // 내가 받은 알림과, 내 닉네임이 적힌 알림
    await tx`
      delete from notification_outbox where recipient_id = ${userId}
        or payload->>'sender_id' = ${userId}`;
    const [profile] = await tx<{ avatar_id: string | null }[]>`
      with before as (select id, avatar_id from profiles where id = ${userId} for update)
      update profiles p set nickname = ${GONE_NAME.ko}, avatar_id = null, friend_code = null,
        notices_seen_at = null, terms_version = null,
        terms_agreed_at = null, ai_consent = false, ai_consent_at = null,
        ai_withdrawn_at = null, ai_notice_version = 1, language = 'ko',
        deleted_at = coalesce(p.deleted_at, ${now})
      from before where p.id = before.id returning before.avatar_id`;
    // 닉네임을 정하기 전에 지울 수도 있다. 로그인 계정을 지울 때까지 기록해 둔다.
    if (!profile) {
      await tx`
        insert into profiles (id, nickname, deleted_at) values (${userId}, ${GONE_NAME.ko}, ${now})`;
    }
    return profile?.avatar_id ?? null;
  });
  if (avatarId) await removeAvatarFile(store, avatarId);
  // 여기서 실패해도 예약 작업이 마저 지운다.
  await eraseAccount(sql, store, deleteLogin, userId, now)
    .catch((e) => console.error("account erase failed", userId, e));
}

/** 삭제가 덜 끝난 계정을 마저 지운다. */
export async function eraseAccounts(
  sql: Sql,
  store: DrawingStore,
  deleteLogin: DeleteLogin,
  now: Date,
) {
  const rows = await sql<{ id: string; deleted_at: Date }[]>`
    select id, deleted_at from profiles where deleted_at is not null and erased_at is null
    order by deleted_at limit 20`;
  let erased = 0;
  for (const { id, deleted_at } of rows) {
    try {
      if (now.getTime() - deleted_at.getTime() > MAX_WAIT) await stopRounds(sql, id, now);
      if (await eraseAccount(sql, store, deleteLogin, id, now)) erased++;
    } catch (e) {
      console.error("account erase failed", id, e);
    }
  }
  return erased;
}

/** 지울 것이 남지 않았으면 true. 여러 번 불러도 된다. */
async function eraseAccount(
  sql: Sql,
  store: DrawingStore,
  deleteLogin: DeleteLogin,
  userId: string,
  now: Date,
): Promise<boolean> {
  await deleteLogin(userId);
  // 로그인 기록에는 이메일이 남는다.
  await sql`
    delete from auth.audit_log_entries
    where payload->>'actor_id' = ${userId} or payload->'traits'->>'user_id' = ${userId}`;
  await eraseAllPosts(sql, store, userId);
  const relay = await sql<{ turn_id: string; open: boolean }[]>`
    select s.turn_id, r.status = 'IN_PROGRESS' as open
    from submissions s join turns t on t.id = s.turn_id join rounds r on r.id = t.round_id
    where t.user_id = ${userId} and s.content_hash <> ''`;
  for (const { turn_id } of relay.filter((s) => !s.open)) {
    await eraseRelayWork(sql, store, turn_id);
  }
  const games = await sql<{ id: string; open: boolean }[]>`
    select s.id, g.closed_at is null as open
    from game_submissions s join game_players p on p.id = s.player_id
    join game_sessions g on g.id = p.session_id
    where p.user_id = ${userId} and s.content_hash <> ''`;
  for (const { id } of games.filter((s) => !s.open)) await eraseGameDrawing(sql, store, id);
  if ([...relay, ...games].some((s) => s.open)) return false;
  await sql`update profiles set erased_at = ${now} where id = ${userId}`;
  return true;
}

/** 너무 오래 멈춰 있는 릴레이를 닫는다. 같은 제시어로 다음 날 다시 시작한다. */
async function stopRounds(sql: Sql, userId: string, now: Date) {
  const rounds = await sql<{ group_id: string }[]>`
    select r.group_id from rounds r join turns t on t.round_id = r.id
    where t.user_id = ${userId} and t.status = 'SUBMITTED' and r.status = 'IN_PROGRESS'`;
  for (const { group_id } of rounds) {
    await sql.begin(async (tx: Db) => {
      await lockGroup(tx, group_id);
      const [round] = await tx<Round[]>`
        select * from rounds where group_id = ${group_id} and status = 'IN_PROGRESS'`;
      if (round) await cancelRound(tx, round, now);
    });
  }
}
