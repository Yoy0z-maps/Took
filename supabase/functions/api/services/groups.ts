import type { Db, Group } from "../db.ts";
import { canonicalCode, generateCode } from "../domain/joinCode.ts";
import { MAX_MEMBERS, MIN_MEMBERS } from "../domain/relay.ts";
import { commonPromptSeq } from "../domain/schedule.ts";
import { collapse, lengthOf } from "../domain/text.ts";
import { conflict, DomainError, invalid, notFound } from "../errors.ts";
import { leaveGames } from "./games.ts";
import { activeMemberIds, getMember, lockGroup, requireMember } from "./access.ts";
import { currentRound, dropParticipant, scheduleNext } from "./rounds.ts";

/** 약관이나 개인정보처리방침이 바뀌어 다시 동의를 받아야 할 때 올린다. */
const TERMS_VERSION = 1;

export function cleanName(value: unknown, limit: number, label: string): string {
  const name = typeof value === "string" ? collapse(value) : "";
  if (!name || lengthOf(name) > limit) throw invalid(`${label}: 1~${limit}자로 적어 주세요.`);
  return name;
}

export async function saveProfile(db: Db, userId: string, nickname: string) {
  await db`
    insert into profiles (id, nickname) values (${userId}, ${nickname})
    on conflict (id) do update set nickname = excluded.nickname
    where profiles.deleted_at is null`;
}

/** 약관에 동의한다. 툭AI에게 그림을 보내는 것은 선택이고 언제든 바꿀 수 있다. */
export async function saveConsent(
  db: Db,
  userId: string,
  terms: unknown,
  ai: unknown,
  now: Date,
) {
  await requireProfile(db, userId);
  if (terms !== undefined) {
    if (terms !== TERMS_VERSION) throw conflict("TERMS_CHANGED", "앱을 새 버전으로 바꿔 주세요.");
    await db`
      update profiles set terms_version = ${TERMS_VERSION}, terms_agreed_at = ${now}
      where id = ${userId}`;
  }
  if (ai !== undefined) {
    if (typeof ai !== "boolean") throw invalid("요청 형식이 올바르지 않아요.");
    await db`
      update profiles set ai_consent = ${ai}, ai_consent_at = ${now} where id = ${userId}`;
  }
}

/** 내 정보. 동의 상태는 본인에게만 준다. */
export async function myAccount(db: Db, userId: string) {
  const [row] = await db`
    select id as user_id, nickname, avatar_id, ai_consent,
      terms_version is not distinct from ${TERMS_VERSION} as terms_agreed
    from profiles where id = ${userId} and deleted_at is null`;
  if (!row) throw notFound();
  return { ...row, terms_version: TERMS_VERSION };
}

export async function requireProfile(db: Db, userId: string) {
  const [profile] = await db`
    select 1 from profiles where id = ${userId} and deleted_at is null`;
  if (!profile) throw conflict("PROFILE_REQUIRED", "먼저 닉네임을 정해 주세요.");
}

async function unusedCode(db: Db): Promise<string> {
  while (true) {
    const code = generateCode();
    const [taken] = await db`select 1 from groups where join_code = ${code}`;
    if (!taken) return code;
  }
}

/** 새 그룹은 만든 한국 날짜의 공통 제시어에서 시작하고, 그 뒤로는 그룹의 속도로 진행한다. */
async function startingPromptSeq(db: Db, createdAt: Date): Promise<number> {
  const [row] = await db<{ day: string }[]>`
    select first_prompt_date::text as day from app_settings`;
  return commonPromptSeq(createdAt, row.day);
}

export async function createGroup(
  db: Db,
  userId: string,
  name: string,
  now: Date,
): Promise<string> {
  await requireProfile(db, userId);
  const [group] = await db<Group[]>`
    insert into groups (name, owner_id, join_code, next_prompt_seq, created_at)
    values (${name}, ${userId}, ${await unusedCode(db)}, ${await startingPromptSeq(db, now)},
      ${now})
    returning *`;
  await db`
    insert into group_members (group_id, user_id, joined_at)
    values (${group.id}, ${userId}, ${now})`;
  return group.id;
}

/** 이미 멤버면 그대로 성공한다. 진행 중인 라운드는 구경하고 다음 회차부터 참여한다. */
export async function joinGroup(
  db: Db,
  userId: string,
  code: unknown,
  now: Date,
): Promise<string> {
  await requireProfile(db, userId);
  const [found] = await db<{ id: string }[]>`
    select id from groups where join_code = ${canonicalCode(String(code ?? ""))}`;
  if (!found) throw new DomainError(404, "INVALID_JOIN_CODE", "코드를 다시 확인해 주세요.");
  const group = await lockGroup(db, found.id);
  const member = await getMember(db, group.id, userId);
  if (member && !member.left_at) return group.id;
  if ((await activeMemberIds(db, group.id)).length >= MAX_MEMBERS) {
    throw conflict("GROUP_FULL", "그룹 정원이 가득 찼어요.");
  }
  await db`
    insert into group_members (group_id, user_id, joined_at) values (${group.id}, ${userId}, ${now})
    on conflict (group_id, user_id) do update set joined_at = excluded.joined_at, left_at = null`;
  if (!group.next_open_at && !(await currentRound(db, group.id))) {
    await scheduleNext(db, group.id, now);
  }
  return group.id;
}

export async function requireOwner(db: Db, group: Group, userId: string) {
  await requireMember(db, group.id, userId);
  if (group.owner_id !== userId) {
    throw new DomainError(403, "ACTION_FORBIDDEN", "방장만 할 수 있어요.");
  }
}

export async function rotateCode(db: Db, userId: string, groupId: string) {
  const group = await lockGroup(db, groupId);
  await requireOwner(db, group, userId);
  await db`update groups set join_code = ${await unusedCode(db)} where id = ${groupId}`;
}

/** 스스로 나가거나(actor == target) 방장이 내보낸다. */
export async function removeMember(
  db: Db,
  actor: string,
  groupId: string,
  target: string,
  now: Date,
) {
  const group = await lockGroup(db, groupId);
  if (actor !== target) await requireOwner(db, group, actor);
  await requireMember(db, groupId, target);
  await db`
    update group_members set left_at = ${now}
    where group_id = ${groupId} and user_id = ${target}`;
  const remaining = await activeMemberIds(db, groupId);
  if (group.owner_id === target && remaining.length) {
    await db`update groups set owner_id = ${remaining[0]} where id = ${groupId}`;
  }
  await dropParticipant(db, group, target, now);
  await leaveGames(db, groupId, target, now);
  if (remaining.length < MIN_MEMBERS) {
    await db`update groups set next_open_at = null where id = ${groupId}`;
  }
}
