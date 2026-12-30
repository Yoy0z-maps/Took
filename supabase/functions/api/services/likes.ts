// 완성된 릴레이에 누르는 좋아요. 댓글처럼 결과를 볼 수 있는 사람만 누른다.
import type { Db } from "../db.ts";
import { requireResult } from "./viewing.ts";

/** 같은 요청을 다시 보내도 결과가 같다. */
export async function setLike(db: Db, userId: string, roundId: string, on: boolean, now: Date) {
  await requireResult(db, userId, roundId);
  if (on) {
    await db`
      insert into round_likes (round_id, user_id, created_at)
      values (${roundId}, ${userId}, ${now}) on conflict do nothing`;
  } else {
    await db`delete from round_likes where round_id = ${roundId} and user_id = ${userId}`;
  }
}
