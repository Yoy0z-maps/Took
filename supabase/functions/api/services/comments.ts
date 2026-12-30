// 완성된 릴레이에 다는 댓글. 진행 중에는 정답이 새어 나갈 수 있어 막는다.
import type { Db } from "../db.ts";
import { collapse, lengthOf } from "../domain/text.ts";
import { conflict, invalid, notFound } from "../errors.ts";
import { ERRORS, fill } from "../i18n.ts";
import { blockedEitherWay } from "./blocks.ts";
import { requireCleanText } from "./filter.ts";
import { reportedByMe } from "./hidden.ts";
import { requireResult } from "./viewing.ts";

const MAX_LENGTH = 200;
const MAX_PER_ROUND = 500;

export async function listComments(db: Db, userId: string, roundId: string) {
  await requireResult(db, userId, roundId);
  return [
    ...await db`
      select c.id, c.user_id, p.nickname, p.avatar_id, c.body, c.created_at
      from comments c join profiles p on p.id = c.user_id
      where c.round_id = ${roundId} and c.user_id not in (${blockedEitherWay(db, userId)})
        and c.id not in (${reportedByMe(db, userId, "COMMENT")})
      order by c.created_at, c.id`,
  ];
}

export async function addComment(
  db: Db,
  userId: string,
  roundId: string,
  id: string,
  value: unknown,
  now: Date,
) {
  await requireResult(db, userId, roundId);
  const body = typeof value === "string" ? collapse(value) : "";
  if (!body || lengthOf(body) > MAX_LENGTH) {
    throw invalid(fill(ERRORS.TEXT_LENGTH, { max: MAX_LENGTH }));
  }
  requireCleanText(body);
  const [{ count }] = await db<{ count: number }[]>`
    select count(*)::int as count from comments where round_id = ${roundId}`;
  if (count >= MAX_PER_ROUND) throw conflict("TOO_MANY_COMMENTS", ERRORS.TOO_MANY_COMMENTS);
  await db`
    insert into comments (id, round_id, user_id, body, created_at)
    values (${id}, ${roundId}, ${userId}, ${body}, ${now})
    on conflict (id) do nothing`;
}

/** 내가 쓴 댓글만 지운다. */
export async function removeComment(db: Db, userId: string, id: string) {
  const removed = await db`
    delete from comments where id = ${id} and user_id = ${userId} returning id`;
  if (!removed.length) throw notFound();
}
