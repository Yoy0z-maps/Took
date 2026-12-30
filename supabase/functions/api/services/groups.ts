import type { Db, Group } from "../db.ts";
import { canonicalCode, generateCode } from "../domain/joinCode.ts";
import { MAX_MEMBERS, MIN_MEMBERS } from "../domain/relay.ts";
import { commonPromptSeq, DEFAULT_ZONE, isZone } from "../domain/schedule.ts";
import { collapse, lengthOf } from "../domain/text.ts";
import { conflict, DomainError, invalid, notFound } from "../errors.ts";
import { ERRORS, fill, type Language, type Texts } from "../i18n.ts";
import { requireCleanText } from "./filter.ts";
import { leaveGames } from "./games.ts";
import { activeMemberIds, getMember, lockGroup, requireMember } from "./access.ts";
import { currentRound, dropParticipant, scheduleNext } from "./rounds.ts";

/** 약관이나 개인정보처리방침이 바뀌어 다시 동의를 받아야 할 때 올린다. */
const TERMS_VERSION = 1;
/** 툭AI 안내에 보내는 것이 늘면 번호를 올린다. 2부터 그림과 함께 적은 답도 보낸다고 알린다. */
export const AI_NOTICE_VERSION = 2;
/** 3부터 부적절한 그림을 거르려고 올리는 그림을 모두 보낸다고 알린다. */
export const FILTER_NOTICE_VERSION = 3;

export function cleanName(value: unknown, limit: number, message: Texts): string {
  const name = typeof value === "string" ? collapse(value) : "";
  if (!name || lengthOf(name) > limit) throw invalid(fill(message, { max: limit }));
  requireCleanText(name);
  return name;
}

export async function saveProfile(db: Db, userId: string, nickname: string) {
  await db`
    insert into profiles (id, nickname) values (${userId}, ${nickname})
    on conflict (id) do update set nickname = excluded.nickname
    where profiles.deleted_at is null`;
}

/** 알림을 이 사람이 마지막으로 쓴 앱의 언어로 보낸다. */
export async function saveLanguage(db: Db, userId: string, language: Language | null) {
  if (!language) return;
  await db`
    update profiles set language = ${language} where id = ${userId} and language <> ${language}`;
}

/** 약관에 동의한다. 툭AI 동의를 거두면 거둔 시각을 남겨, 아직 묻지 않은 사람과 구별한다. */
export async function saveConsent(
  db: Db,
  userId: string,
  terms: unknown,
  ai: unknown,
  notice: unknown,
  now: Date,
) {
  await requireProfile(db, userId);
  if (terms !== undefined) {
    if (terms !== TERMS_VERSION) throw conflict("TERMS_CHANGED", ERRORS.TERMS_CHANGED);
    await db`
      update profiles set terms_version = ${TERMS_VERSION}, terms_agreed_at = ${now}
      where id = ${userId}`;
  }
  if (ai !== undefined) {
    // 예전 앱은 안내의 번호를 보내지 않는다. 그림만 보낸다고 알린 안내다.
    const seen = notice ?? 1;
    if (typeof ai !== "boolean" || !Number.isInteger(seen)) throw invalid(ERRORS.BAD_REQUEST);
    await db`
      update profiles set ai_consent = ${ai}, ai_consent_at = ${now},
        ai_notice_version = case when ${ai} then least(${seen as number}::int, ${FILTER_NOTICE_VERSION}::int)
          else ai_notice_version end,
        ai_withdrawn_at = case
          when ${ai} then null
          when ai_consent then ${now}::timestamptz
          else ai_withdrawn_at end
      where id = ${userId}`;
  }
}

/** 내 정보. 동의 상태는 본인에게만 준다. */
export async function myAccount(db: Db, userId: string) {
  const [row] = await db`
    select id as user_id, nickname, avatar_id, ai_consent,
      ai_withdrawn_at is null and (not ai_consent or ai_notice_version < ${AI_NOTICE_VERSION})
        as ai_notice_due,
      -- 예전 앱은 3번 안내를 모른다. ai_notice_due를 켜면 안내 화면에서 나올 수 없으므로 따로 준다.
      ai_withdrawn_at is null and (not ai_consent or ai_notice_version < ${FILTER_NOTICE_VERSION})
        as filter_notice_due,
      terms_version is not distinct from ${TERMS_VERSION} as terms_agreed
    from profiles where id = ${userId} and deleted_at is null`;
  if (!row) throw notFound();
  return { ...row, terms_version: TERMS_VERSION };
}

export async function requireProfile(db: Db, userId: string) {
  const [profile] = await db`
    select 1 from profiles where id = ${userId} and deleted_at is null`;
  if (!profile) throw conflict("PROFILE_REQUIRED", ERRORS.PROFILE_REQUIRED);
}

async function unusedCode(db: Db): Promise<string> {
  while (true) {
    const code = generateCode();
    const [taken] = await db`select 1 from groups where join_code = ${code}`;
    if (!taken) return code;
  }
}

/** 앱이 보낸 시간대. DB가 모르는 이름이 하나라도 저장되면 모든 그룹의 게임이 멈추므로 DB에도 물어본다. */
export async function groupZone(db: Db, value: unknown): Promise<string> {
  if (!isZone(value)) return DEFAULT_ZONE;
  const known = await db`select now() at time zone ${value}`.then(() => true, () => false);
  return known ? value : DEFAULT_ZONE;
}

/** 새 그룹은 만든 지역 날짜의 공통 제시어에서 시작하고, 그 뒤로는 그룹의 속도로 진행한다. */
async function startingPromptSeq(db: Db, createdAt: Date, zone: string): Promise<number> {
  const [row] = await db<{ day: string }[]>`
    select first_prompt_date::text as day from app_settings`;
  return commonPromptSeq(createdAt, row.day, zone);
}

export async function createGroup(
  db: Db,
  userId: string,
  name: string,
  zone: string,
  now: Date,
): Promise<string> {
  await requireProfile(db, userId);
  const [group] = await db<Group[]>`
    insert into groups (name, owner_id, join_code, next_prompt_seq, time_zone, created_at)
    values (${name}, ${userId}, ${await unusedCode(db)},
      ${await startingPromptSeq(db, now, zone)}, ${zone}, ${now})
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
  if (!found) throw new DomainError(404, "INVALID_JOIN_CODE", ERRORS.INVALID_JOIN_CODE);
  const group = await lockGroup(db, found.id);
  const member = await getMember(db, group.id, userId);
  if (member && !member.left_at) return group.id;
  if ((await activeMemberIds(db, group.id)).length >= MAX_MEMBERS) {
    throw conflict("GROUP_FULL", ERRORS.GROUP_FULL);
  }
  await db`
    insert into group_members (group_id, user_id, joined_at) values (${group.id}, ${userId}, ${now})
    on conflict (group_id, user_id) do update set
      joined_at = excluded.joined_at, left_at = null, notify = true`;
  if (!group.next_open_at && !(await currentRound(db, group.id))) {
    await scheduleNext(db, group.id, now);
  }
  return group.id;
}

export async function requireOwner(db: Db, group: Group, userId: string) {
  await requireMember(db, group.id, userId);
  if (group.owner_id !== userId) {
    throw new DomainError(403, "ACTION_FORBIDDEN", ERRORS.OWNER_ONLY);
  }
}

export async function rotateCode(db: Db, userId: string, groupId: string) {
  const group = await lockGroup(db, groupId);
  await requireOwner(db, group, userId);
  await db`update groups set join_code = ${await unusedCode(db)} where id = ${groupId}`;
}

/** 이 그룹의 알림을 받을지 정한다. 본인 것만 바꾼다. */
export async function setNotify(db: Db, userId: string, groupId: string, on: unknown) {
  if (typeof on !== "boolean") throw invalid(ERRORS.BAD_REQUEST);
  await requireMember(db, groupId, userId);
  await db`
    update group_members set notify = ${on} where group_id = ${groupId} and user_id = ${userId}`;
}

/** 이 그룹에서 그린 내 그림을 메인에도 보일지 정한다. 본인 것만 바꾼다. */
export async function setOnHome(db: Db, userId: string, groupId: string, on: unknown) {
  if (typeof on !== "boolean") throw invalid(ERRORS.BAD_REQUEST);
  await requireMember(db, groupId, userId);
  await db`
    update group_members set on_home = ${on} where group_id = ${groupId} and user_id = ${userId}`;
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
