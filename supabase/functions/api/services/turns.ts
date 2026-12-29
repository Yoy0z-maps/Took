import type { Db, Round, Turn } from "../db.ts";
import type { Drawing } from "../domain/drawing.ts";
import { nudgeAvailableAt } from "../domain/nudge.ts";
import { collapse, isCorrect, lengthOf, reveals } from "../domain/text.ts";
import { outputOf } from "../domain/types.ts";
import { conflict, invalid, notFound } from "../errors.ts";
import type { DrawingStore } from "../storage.ts";
import { lockGroup, requireMember } from "./access.ts";
import { activateNext, completeRound, getSubmission, notify } from "./rounds.ts";

const notActive = () => conflict("TURN_NOT_ACTIVE", "지금은 참여할 수 있는 차례가 아니에요.");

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
export async function getInput(db: Db, userId: string, turnId: string) {
  const { turn, round } = await ownTurn(db, userId, turnId, false);
  if (turn.status !== "ACTIVE") throw notActive();
  const text = turn.input_kind === "PROMPT"
    ? round.prompt_text
    : (await getSubmission(db, turn.input_turn_id!))!.body;
  return { turn, text };
}

async function sha256(data: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function submit(
  db: Db,
  store: DrawingStore,
  userId: string,
  turnId: string,
  content: string | Drawing,
  idempotencyKey: string,
  now: Date,
): Promise<{ roundId: string; status: Round["status"] }> {
  const text = typeof content === "string" ? collapse(content) : null;
  const drawing = typeof content === "string" ? null : content;
  const hash = await sha256(drawing?.original ?? new TextEncoder().encode(text!));

  const { turn, round } = await ownTurn(db, userId, turnId, true);
  const previous = await getSubmission(db, turnId);
  if (previous) {
    if (previous.idempotency_key !== idempotencyKey) {
      throw conflict("ALREADY_SUBMITTED", "이미 제출한 차례예요.");
    }
    if (previous.content_hash !== hash) {
      throw conflict("IDEMPOTENCY_CONFLICT", "같은 요청 키로 다른 내용을 보냈어요.");
    }
    return { roundId: round.id, status: round.status };
  }
  if (turn.status !== "ACTIVE" || round.status !== "IN_PROGRESS") throw notActive();
  if ((drawing !== null) !== (outputOf(turn.role) === "DRAWING")) {
    throw conflict("ROLE_MISMATCH", "역할이 바뀌었어요. 화면을 새로 고쳐 주세요.");
  }

  let imageKey: string | null = null;
  if (drawing) {
    imageKey = `${round.id}/${turnId}`;
    await Promise.all([
      store.put(`${imageKey}.png`, drawing.original),
      store.put(`${imageKey}.blurred.png`, drawing.blurred),
    ]);
  } else {
    const limit = turn.role === "GUESS" ? 40 : 80;
    if (!text || lengthOf(text) > limit) throw invalid(`1~${limit}자로 적어 주세요.`);
    // 제시어를 본 사람에게만 검사한다. 다른 사람에게 하면 정답 여부가 새어 나간다.
    if (turn.input_kind === "PROMPT" && reveals(text, round.prompt_text)) {
      throw invalid("제시어를 그대로 쓰면 안 돼요.", "HINT_REVEALS_PROMPT");
    }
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
  await completeRound(db, round, isCorrect(text!, round.prompt_text, round.aliases), now);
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
  if (!turn) throw conflict("NO_ACTIVE_TURN", "지금은 찌를 사람이 없어요.");
  if (turn.user_id === senderId) throw conflict("CANNOT_NUDGE_SELF", "지금은 내 차례예요!");
  if (now < (await nudgeableAt(db, senderId, turn))) {
    throw conflict("NUDGE_TOO_SOON", "조금 더 기다렸다가 찔러 주세요.");
  }
  const [{ id }] = await db<{ id: string }[]>`
    insert into nudges (turn_id, sender_id, created_at) values (${turn.id}, ${senderId}, ${now})
    returning id`;
  const [sender] = await db<{ nickname: string }[]>`
    select nickname from profiles where id = ${senderId}`;
  await notify(db, {
    key: `nudge:${id}`,
    kind: "NUDGE",
    to: turn.user_id,
    body: `툭! ${sender.nickname}님이 기다리고 있어. 네 차례야!`,
    data: { group_id: groupId, turn_id: turn.id }, // 발송 직전에 아직 이 차례인지 확인하는 용도
  }, now);
  return nudgeAvailableAt(turn.activated_at!, now);
}
