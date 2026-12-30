// 차단. 친구가 끊기고 서로의 페이지와 댓글이 보이지 않는다. 상대에게는 알리지 않는다.
// 같은 그룹이면 릴레이는 이어지고, 끝난 결과에서 그 사람의 것만 차단한 사람에게 가린다.
import type { Db } from "../db.ts";
import { invalid, notFound } from "../errors.ts";
import { ERRORS } from "../i18n.ts";
import { requireProfile } from "./groups.ts";
import type { Person } from "./viewing.ts";

/** 내가 차단한 사람들. 다른 질의 안에 넣어 쓴다. */
export const blockedByMe = (db: Db, me: string) =>
  db`select blocked_id from blocks where blocker_id = ${me}`;

/** 내가 차단했거나 나를 차단한 사람들. */
export const blockedEitherWay = (db: Db, me: string) =>
  db`select blocked_id from blocks where blocker_id = ${me}
    union all select blocker_id from blocks where blocked_id = ${me}`;

export async function hasBlocked(db: Db, blocker: string, blocked: string): Promise<boolean> {
  const [row] = await db`
    select 1 from blocks where blocker_id = ${blocker} and blocked_id = ${blocked}`;
  return Boolean(row);
}

export const listBlocked = async (db: Db, me: string): Promise<Set<string>> =>
  new Set((await db<{ blocked_id: string }[]>`${blockedByMe(db, me)}`).map((r) => r.blocked_id));

/** 두 사람의 친구 관계와 차단을 바꾸는 일을 줄 세운다. 차단하는 순간 친구가 되는 일이 없게 한다. */
export const lockPair = (db: Db, a: string, b: string) =>
  db`select pg_advisory_xact_lock(hashtextextended(${[a, b].sort().join(":")}, 0))`;

/** 여러 번 눌러도 된다. */
export async function block(db: Db, me: string, other: string, now: Date) {
  await requireProfile(db, me);
  if (me === other) throw invalid(ERRORS.BAD_REQUEST);
  const [there] = await db`select 1 from profiles where id = ${other} and deleted_at is null`;
  if (!there) throw notFound();
  await lockPair(db, me, other);
  await db`
    insert into blocks (blocker_id, blocked_id, created_at) values (${me}, ${other}, ${now})
    on conflict do nothing`;
  await db`
    delete from friendships where user_a = least(${me}::uuid, ${other}::uuid)
      and user_b = greatest(${me}::uuid, ${other}::uuid)`;
}

/** 차단만 푼다. 친구는 다시 요청해야 한다. */
export async function unblock(db: Db, me: string, other: string) {
  await db`delete from blocks where blocker_id = ${me} and blocked_id = ${other}`;
}

export const listBlocks = async (db: Db, me: string): Promise<Person[]> => [
  ...await db<Person[]>`
    select p.id as user_id, p.nickname, p.avatar_id from blocks b
    join profiles p on p.id = b.blocked_id where b.blocker_id = ${me}
    order by b.created_at desc, p.id`,
];
