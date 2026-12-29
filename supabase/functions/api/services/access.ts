import type { Db, Group, Member } from "../db.ts";
import { notFound } from "../errors.ts";

/** 그룹 상태를 바꾸는 모든 작업은 이 행 잠금 하나로 줄을 세운다. */
export async function lockGroup(db: Db, groupId: string): Promise<Group> {
  const [group] = await db<Group[]>`select * from groups where id = ${groupId} for update`;
  if (!group) throw notFound();
  return group;
}

export async function getMember(db: Db, groupId: string, userId: string): Promise<Member | null> {
  const [member] = await db<Member[]>`
    select * from group_members where group_id = ${groupId} and user_id = ${userId}`;
  return member ?? null;
}

export async function requireMember(db: Db, groupId: string, userId: string): Promise<Member> {
  const member = await getMember(db, groupId, userId);
  if (!member || member.left_at) throw notFound();
  return member;
}

export async function activeMemberIds(db: Db, groupId: string): Promise<string[]> {
  const rows = await db<{ user_id: string }[]>`
    select user_id from group_members where group_id = ${groupId} and left_at is null
    order by joined_at, user_id`;
  return rows.map((r) => r.user_id);
}
