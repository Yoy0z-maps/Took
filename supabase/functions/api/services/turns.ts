import type { Db, Round, Sql, Turn } from "../db.ts";
import type { Drawing } from "../domain/drawing.ts";
import { aiAvailable } from "../domain/games.ts";
import { nudgeAvailableAt } from "../domain/nudge.ts";
import { collapse, isCorrect, lengthOf } from "../domain/text.ts";
import { outputOf } from "../domain/types.ts";
import { answersOf, promptOf } from "../domain/versions.ts";
import type { GameAi } from "../gameAi.ts";
import { conflict, invalid, notFound } from "../errors.ts";
import { ERRORS, fill, type Language, PUSH } from "../i18n.ts";
import { sha256 } from "../hash.ts";
import type { DrawingStore } from "../storage.ts";
import { lockGroup, requireMember } from "./access.ts";
import { hasBlocked } from "./blocks.ts";
import { requireCleanText } from "./filter.ts";
import { AI_NOTICE_VERSION } from "./groups.ts";
import { activateNext, completeRound, getSubmission, notify } from "./rounds.ts";

const notActive = () => conflict("TURN_NOT_ACTIVE", ERRORS.TURN_NOT_ACTIVE);

async function ownTurn(db: Db, userId: string, turnId: string, lock: boolean) {
  const [row] = await db<{ user_id: string; group_id: string }[]>`
    select t.user_id, r.group_id from turns t join rounds r on r.id = t.round_id
    where t.id = ${turnId}`;
  if (!row || row.user_id !== userId) throw notFound();
  if (lock) await lockGroup(db, row.group_id);
  await requireMember(db, row.group_id, userId);
  // 잠금을 얻은 뒤의 상태로 읽는다.
  const [turn] = await db<Turn[]>`select * from turns where id = ${turnId}`;
  const [round] = await db<Round[]>`select * from rounds where id = ${turn.round_id}`;
  return { turn, round };
}

/** 활성 차례의 입력. 그림이면 text가 null이다. */
export async function getInput(db: Db, userId: string, turnId: string, language: Language) {
  const { turn, round } = await ownTurn(db, userId, turnId, false);
  if (turn.status !== "ACTIVE") throw notActive();
  const text = turn.input_kind === "PROMPT"
    ? promptOf(round, language)
    : (await getSubmission(db, turn.input_turn_id!))!.body;
  return { turn, text };
}

/** 정답과 똑같지 않은 추측을 툭AI가 정답으로 볼 만한지. 물을 수 없거나 실패하면 틀린 것으로 하고 릴레이는 끝난다. */
export async function isClose(
  sql: Sql,
  ai: GameAi,
  userId: string,
  turnId: string,
  content: string,
): Promise<boolean> {
  const guess = collapse(content);
  if (!/[\p{L}\p{N}]/u.test(guess) || lengthOf(guess) > 40) return false;
  // 적은 답을 보낸다는 안내에 동의한 사람의 것만 보낸다. 방장이 툭AI를 끈 그룹도 보내지 않는다.
  const [round] = await sql<(Round & { time_zone: string })[]>`
    select r.*, g.time_zone from turns t
    join rounds r on r.id = t.round_id
    join groups g on g.id = r.group_id
    join profiles p on p.id = t.user_id
    join group_members m on m.group_id = g.id and m.user_id = p.id and m.left_at is null
    where t.id = ${turnId} and t.user_id = ${userId} and t.role = 'GUESS' and t.status = 'ACTIVE'
      and r.status = 'IN_PROGRESS' and g.ai_judge
      and p.ai_consent and p.ai_notice_version >= ${AI_NOTICE_VERSION}`;
  if (!round || !aiAvailable(round.time_zone)) return false;
  const answers = answersOf(round.prompt_text, round.aliases, round.versions);
  if (isCorrect(guess, answers)) return false;
  try {
    return await ai.accepts([...new Set(answers)], guess) === true;
  } catch (e) {
    console.error("guess check failed", turnId, e instanceof Error ? e.message : e);
    return false;
  }
}

export async function submit(
  db: Db,
  store: DrawingStore,
  userId: string,
  turnId: string,
  content: string | Drawing,
  idempotencyKey: string,
  now: Date,
  close = false,
): Promise<{ roundId: string; status: Round["status"] }> {
  const text = typeof content === "string" ? collapse(content) : null;
  const drawing = typeof content === "string" ? null : content;
  const hash = await sha256(drawing?.original ?? new TextEncoder().encode(text!));

  const { turn, round } = await ownTurn(db, userId, turnId, true);
  const previous = await getSubmission(db, turnId);
  if (previous) {
    if (previous.idempotency_key !== idempotencyKey) {
      throw conflict("ALREADY_SUBMITTED", ERRORS.TURN_SUBMITTED);
    }
    if (previous.content_hash !== hash) {
      throw conflict("IDEMPOTENCY_CONFLICT", ERRORS.IDEMPOTENCY_CONFLICT);
    }
    return { roundId: round.id, status: round.status };
  }
  if (turn.status !== "ACTIVE" || round.status !== "IN_PROGRESS") throw notActive();
  if ((drawing !== null) !== (outputOf(turn.role) === "DRAWING")) {
    throw conflict("ROLE_MISMATCH", ERRORS.ROLE_MISMATCH);
  }

  let imageKey: string | null = null;
  if (drawing) {
    imageKey = `${round.id}/${turnId}`;
    await Promise.all([
      store.put(`${imageKey}.png`, drawing.original),
      store.put(`${imageKey}.blurred.png`, drawing.blurred),
    ]);
  } else {
    if (!text || lengthOf(text) > 40) throw invalid(fill(ERRORS.TEXT_LENGTH, { max: 40 }));
    // 제시어에 우연히 거르는 말이 들어 있어도 정답은 막지 않는다.
    const answers = answersOf(round.prompt_text, round.aliases, round.versions);
    if (!isCorrect(text, answers)) requireCleanText(text);
  }
  await db`
    insert into submissions
      (turn_id, kind, body, image_key, content_hash, idempotency_key, created_at)
    values (${turnId}, ${drawing ? "DRAWING" : "TEXT"}, ${text}, ${imageKey}, ${hash},
      ${idempotencyKey}, ${now})`;
  await db`update turns set status = 'SUBMITTED', submitted_at = ${now} where id = ${turnId}`;
  if (turn.role !== "GUESS") {
    await activateNext(db, round, now);
    return { roundId: round.id, status: "IN_PROGRESS" };
  }
  const exact = isCorrect(text!, answersOf(round.prompt_text, round.aliases, round.versions));
  await completeRound(db, round, exact ? "EXACT" : close ? "CLOSE" : "WRONG", now);
  return { roundId: round.id, status: "COMPLETED" };
}

export async function nudgeableAt(db: Db, senderId: string, turn: Turn): Promise<Date> {
  const [last] = await db<{ created_at: Date }[]>`
    select created_at from nudges where turn_id = ${turn.id} and sender_id = ${senderId}
    order by created_at desc limit 1`;
  return nudgeAvailableAt(turn.activated_at!, last?.created_at ?? null);
}

/** 현재 차례인 사람을 툭! 찌르고, 다시 찌를 수 있는 시각을 돌려준다. */
export async function nudge(db: Db, senderId: string, groupId: string, now: Date): Promise<Date> {
  await requireMember(db, groupId, senderId);
  await lockGroup(db, groupId);
  await requireMember(db, groupId, senderId);
  const [turn] = await db<Turn[]>`
    select t.* from turns t join rounds r on r.id = t.round_id
    where r.group_id = ${groupId} and r.status = 'IN_PROGRESS' and t.status = 'ACTIVE'`;
  if (!turn) throw conflict("NO_ACTIVE_TURN", ERRORS.NO_ACTIVE_TURN);
  if (turn.user_id === senderId) throw conflict("CANNOT_NUDGE_SELF", ERRORS.CANNOT_NUDGE_SELF);
  if (now < (await nudgeableAt(db, senderId, turn))) {
    throw conflict("NUDGE_TOO_SOON", ERRORS.NUDGE_TOO_SOON);
  }
  const [{ id }] = await db<{ id: string }[]>`
    insert into nudges (turn_id, sender_id, created_at) values (${turn.id}, ${senderId}, ${now})
    returning id`;
  const [sender] = await db<{ nickname: string }[]>`
    select nickname from profiles where id = ${senderId}`;
  // 나를 차단한 사람에게는 알림이 가지 않는다. 찌른 사람은 알 수 없다.
  if (await hasBlocked(db, turn.user_id, senderId)) {
    return nudgeAvailableAt(turn.activated_at!, now);
  }
  await notify(db, {
    key: `nudge:${id}`,
    kind: "NUDGE",
    to: turn.user_id,
    body: fill(PUSH.NUDGE, { name: sender.nickname }),
    data: { group_id: groupId, turn_id: turn.id, sender_id: senderId },
  }, now);
  return nudgeAvailableAt(turn.activated_at!, now);
}
