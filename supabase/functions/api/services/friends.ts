// 친구. 한쪽만 따라가는 관계는 없고, 요청을 받아 주면 서로 친구가 된다.
import type { Db } from "../db.ts";
import { canonicalCode, generateCode } from "../domain/joinCode.ts";
import { conflict, DomainError, notFound } from "../errors.ts";
import { ERRORS, fill, PUSH } from "../i18n.ts";
import { hasBlocked, lockPair } from "./blocks.ts";
import { requireProfile } from "./groups.ts";
import { notify } from "./rounds.ts";
import type { Person } from "./viewing.ts";

/** SENT: 내가 보낸 요청 / RECEIVED: 내가 받은 요청 / BLOCKED: 내가 차단한 사람 */
export type Relation = "ME" | "FRIENDS" | "SENT" | "RECEIVED" | "BLOCKED" | "NONE";

const CODE_LENGTH = 8; // 그룹 코드(6자)와 헷갈리지 않게 길이를 다르게 한다.

/** user와 친구인 사람들의 ID. 다른 질의 안에 넣어 쓴다. */
export const friendIds = (db: Db, userId: string) =>
  db`select case when f.user_a = ${userId} then f.user_b else f.user_a end
    from friendships f where ${userId} in (f.user_a, f.user_b) and f.accepted_at is not null`;

const pair = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

export async function relationOf(db: Db, me: string, other: string): Promise<Relation> {
  if (me === other) return "ME";
  const [a, b] = pair(me, other);
  const [row] = await db<{ requested_by: string; accepted_at: Date | null }[]>`
    select requested_by, accepted_at from friendships where user_a = ${a} and user_b = ${b}`;
  if (!row) return await hasBlocked(db, me, other) ? "BLOCKED" : "NONE";
  return row.accepted_at ? "FRIENDS" : row.requested_by === me ? "SENT" : "RECEIVED";
}

/** 친구만 할 수 있는 일. 친구가 아니면 있는지도 알려 주지 않는다. */
export async function requireFriend(db: Db, me: string, other: string) {
  if (await relationOf(db, me, other) !== "FRIENDS") throw notFound();
}

export async function friendCount(db: Db, userId: string): Promise<number> {
  const [{ count }] = await db<{ count: number }[]>`
    select count(*)::int as count from friendships
    where ${userId} in (user_a, user_b) and accepted_at is not null`;
  return count;
}

export async function listFriends(db: Db, userId: string) {
  await requireProfile(db, userId);
  const rows = await db<(Person & { requested_by: string; accepted: boolean })[]>`
    select p.id as user_id, p.nickname, p.avatar_id, f.requested_by,
      f.accepted_at is not null as accepted
    from friendships f
    join profiles p on p.id = case when f.user_a = ${userId} then f.user_b else f.user_a end
    where ${userId} in (f.user_a, f.user_b)
    order by p.nickname, p.id`;
  const pick = (keep: (r: (typeof rows)[number]) => boolean): Person[] =>
    rows.filter(keep).map(({ user_id, nickname, avatar_id }) => ({ user_id, nickname, avatar_id }));
  return {
    code: await friendCode(db, userId),
    friends: pick((r) => r.accepted),
    received: pick((r) => !r.accepted && r.requested_by !== userId),
    sent: pick((r) => !r.accepted && r.requested_by === userId),
  };
}

async function friendCode(db: Db, userId: string): Promise<string> {
  while (true) {
    const code = generateCode(CODE_LENGTH);
    const [row] = await db<{ friend_code: string }[]>`
      update profiles set friend_code = coalesce(friend_code, ${code}) where id = ${userId}
        and (friend_code is not null or not exists (select 1 from profiles where friend_code = ${code}))
      returning friend_code`;
    if (row) return row.friend_code;
  }
}

/** 코드의 주인. 친구 요청을 보내기 전에 누구인지 정한다. 나를 차단한 사람이면 틀린 코드처럼 답한다. */
export async function ownerOfCode(db: Db, me: string, code: unknown): Promise<string> {
  const [found] = await db<{ id: string }[]>`
    select id from profiles
    where friend_code = ${canonicalCode(String(code ?? ""))} and deleted_at is null`;
  if (!found || await hasBlocked(db, found.id, me)) {
    throw new DomainError(404, "INVALID_FRIEND_CODE", ERRORS.INVALID_FRIEND_CODE);
  }
  return found.id;
}

/** 친구 요청을 보낸다. 상대가 먼저 보냈으면 바로 친구가 된다. 여러 번 눌러도 된다. */
export async function befriend(db: Db, me: string, other: string, now: Date): Promise<Relation> {
  await requireProfile(db, me);
  if (me === other) throw conflict("CANNOT_BEFRIEND_SELF", ERRORS.CANNOT_BEFRIEND_SELF);
  const [there] = await db`select 1 from profiles where id = ${other} and deleted_at is null`;
  if (!there) throw notFound();
  await lockPair(db, me, other);
  if (await hasBlocked(db, other, me)) throw notFound();
  if (await hasBlocked(db, me, other)) throw conflict("BLOCKED", ERRORS.BLOCKED);
  const [a, b] = pair(me, other);
  const [changed] = await db<{ accepted_at: Date | null }[]>`
    insert into friendships as f (user_a, user_b, requested_by, requested_at)
    values (${a}, ${b}, ${me}, ${now})
    on conflict (user_a, user_b) do update set accepted_at = ${now}
      where f.requested_by <> ${me} and f.accepted_at is null
    returning f.accepted_at`;
  if (changed) {
    const kind = changed.accepted_at ? "FRIEND_ACCEPTED" : "FRIEND_REQUEST";
    // 요청을 거두고 다시 보내기를 되풀이해도 알림은 하루에 한 번만 간다.
    await tellPerson(db, me, other, kind, now.toISOString().slice(0, 10), now);
  }
  return await relationOf(db, me, other);
}

/** 친구를 끊거나, 받은 요청을 거절하거나, 보낸 요청을 거둔다. 상대에게 알리지 않는다. */
export async function unfriend(db: Db, me: string, other: string) {
  const [a, b] = pair(me, other);
  await db`delete from friendships where user_a = ${a} and user_b = ${b}`;
}

/** 그룹과 상관없는 알림. 누르면 보낸 사람의 페이지나 내 페이지가 열린다. */
export async function tellPerson(
  db: Db,
  from: string,
  to: string,
  kind: "FRIEND_REQUEST" | "FRIEND_ACCEPTED" | "PORTRAIT",
  once: string,
  now: Date,
) {
  const [{ nickname }] = await db<{ nickname: string }[]>`
    select nickname from profiles where id = ${from}`;
  await notify(db, {
    key: `${kind}:${from}:${to}:${once}`,
    kind,
    to,
    body: fill(PUSH[kind], { name: nickname }),
    data: {
      sender_id: from,
      url: kind === "PORTRAIT" ? "took://portraits" : `took://people/${from}`,
    },
  }, now);
}
