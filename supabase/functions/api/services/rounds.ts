import type { Db, Group, Prompt, Round, Submission, Turn } from "../db.ts";
import { assignOrder, MIN_MEMBERS, planRoles, replanRoles } from "../domain/relay.ts";
import { nextOpening } from "../domain/schedule.ts";
import type { Content } from "../domain/types.ts";
import { activeMemberIds, lockGroup } from "./access.ts";

export async function currentRound(db: Db, groupId: string): Promise<Round | null> {
  const [round] = await db<Round[]>`
    select * from rounds where group_id = ${groupId} and status = 'IN_PROGRESS'`;
  return round ?? null;
}

export const turnsOf = (db: Db, roundId: string) =>
  db<Turn[]>`select * from turns where round_id = ${roundId} order by position`;

export async function getSubmission(db: Db, turnId: string): Promise<Submission | null> {
  const [row] = await db<Submission[]>`select * from submissions where turn_id = ${turnId}`;
  return row ?? null;
}

/** 보낼 푸시를 게임 진행과 같은 트랜잭션에 쌓는다. 본문에 제시어나 답을 넣지 않는다.
 * turn_id가 있으면 보내기 직전에 아직 그 차례인지 확인한다. */
export async function notify(
  db: Db,
  push: { key: string; kind: string; to: string; body: string; data: Record<string, string> },
  now: Date,
) {
  await db`
    insert into notification_outbox (event_key, kind, recipient_id, payload, created_at, next_attempt_at)
    values (${push.key}, ${push.kind}, ${push.to},
      ${db.json({ body: push.body, ...push.data })}, ${now}, ${now})`;
}

/** 다른 라운드에서 이 제시어를 직접 봤거나 결과가 공개된 사람. */
async function peopleWhoKnow(db: Db, promptSeq: number, users: string[]): Promise<Set<string>> {
  const rows = await db<{ user_id: string }[]>`
    select distinct t.user_id from turns t join rounds r on r.id = t.round_id
    where t.user_id in ${db(users)} and r.prompt_seq = ${promptSeq}
      and (t.input_kind = 'PROMPT' or r.status = 'COMPLETED')`;
  return new Set(rows.map((r) => r.user_id));
}

export async function openRoundIfDue(
  db: Db,
  groupId: string,
  now: Date,
  random: () => number,
): Promise<boolean> {
  const group = await lockGroup(db, groupId);
  if (!group.next_open_at || group.next_open_at > now) return false;
  const members = await activeMemberIds(db, groupId);
  if (members.length < MIN_MEMBERS || (await currentRound(db, groupId))) return false;
  const [prompt] = await db<Prompt[]>`select * from prompts where seq = ${group.next_prompt_seq}`;
  if (!prompt) return false; // 아직 배포되지 않음. 예약을 남겨 두면 배포 직후 열린다.

  const known = await peopleWhoKnow(db, group.next_prompt_seq, members);
  const order = assignOrder(members, known, random);
  const roles = planRoles(order.length, "PROMPT")!;
  const [round] = await db<Round[]>`
    insert into rounds (group_id, prompt_seq, prompt_text, aliases, status, opened_at)
    values (${groupId}, ${group.next_prompt_seq}, ${prompt.text}, ${prompt.aliases},
      'IN_PROGRESS', ${now})
    returning *`;
  const turns = order.map((user_id, i) => ({
    round_id: round.id,
    user_id,
    position: i + 1,
    role: roles[i],
    status: "WAITING",
  }));
  await db`insert into turns ${db(turns)}`;
  await db`update groups set next_open_at = null where id = ${groupId}`;
  await activateNext(db, round, now);
  return true;
}

export async function activateNext(db: Db, round: Round, now: Date) {
  const turns = await turnsOf(db, round.id);
  const turn = turns.find((t) => t.status === "WAITING")!;
  const source = turns.findLast((t) => t.status === "SUBMITTED");
  const kind: Content = source ? (await getSubmission(db, source.id))!.kind : "PROMPT";
  await db`
    update turns set status = 'ACTIVE', activated_at = ${now}, input_kind = ${kind},
      input_turn_id = ${source?.id ?? null}
    where id = ${turn.id}`;
  await notify(db, {
    key: `turn:${turn.id}`,
    kind: "YOUR_TURN",
    to: turn.user_id,
    body: "지금 네 차례야! 친구에게 재미를 툭!",
    data: { group_id: round.group_id, turn_id: turn.id },
  }, now);
}

/** 2명 이상이면 다음 날로 예약하고, 모자라면 예약을 지운다. */
export async function scheduleNext(db: Db, groupId: string, now: Date) {
  const enough = (await activeMemberIds(db, groupId)).length >= MIN_MEMBERS;
  await db`
    update groups set next_open_at = ${enough ? nextOpening(now) : null} where id = ${groupId}`;
}

export async function completeRound(db: Db, round: Round, correct: boolean, now: Date) {
  await db`
    update rounds set status = 'COMPLETED', closed_at = ${now}, guessed_correctly = ${correct}
    where id = ${round.id}`;
  await db`
    update groups set next_prompt_seq = ${round.prompt_seq + 1} where id = ${round.group_id}`;
  await scheduleNext(db, round.group_id, now);
  for (const userId of await activeMemberIds(db, round.group_id)) {
    await notify(db, {
      key: `done:${round.id}:${userId}`,
      kind: "ROUND_COMPLETED",
      to: userId,
      body: "릴레이가 완성됐어! 어떻게 바뀌었을까?",
      data: { group_id: round.group_id },
    }, now);
  }
}

/** 그룹을 나간 사람의 남은 차례를 없애고 릴레이를 이어 붙인다. */
export async function dropParticipant(db: Db, group: Group, userId: string, now: Date) {
  const round = await currentRound(db, group.id);
  if (!round) return;
  const turns = await turnsOf(db, round.id);
  const mine = turns.find((t) => t.user_id === userId);
  if (!mine || (mine.status !== "WAITING" && mine.status !== "ACTIVE")) return;
  await db`update turns set status = 'REMOVED' where id = ${mine.id}`;

  const active = turns.find((t) => t.status === "ACTIVE" && t !== mine);
  const waiting = turns.filter((t) => t.status === "WAITING" && t !== mine);
  const source = turns.findLast((t) => t.status === "SUBMITTED");
  const given: Content = source ? (await getSubmission(db, source.id))!.kind : "PROMPT";
  const plan = replanRoles(waiting.length, given, active?.role ?? null);
  if (!plan) {
    // 추측할 그림을 만들 수 없다. 같은 제시어로 다음 날 다시 시작한다.
    await db`
      update turns set status = 'REMOVED'
      where round_id = ${round.id} and status in ('WAITING', 'ACTIVE')`;
    await db`
      update rounds set status = 'CANCELLED', closed_at = ${now} where id = ${round.id}`;
    await scheduleNext(db, group.id, now);
    return;
  }
  if (active) await db`update turns set role = ${plan.active} where id = ${active.id}`;
  for (const [i, turn] of waiting.entries()) {
    await db`update turns set role = ${plan.waiting[i]} where id = ${turn.id}`;
  }
  if (!active) await activateNext(db, round, now);
}
