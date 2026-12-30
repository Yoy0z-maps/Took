// 내가 신고한 것. 운영자가 확인하기 전에도 나에게는 바로 가린다. 다른 질의 안에 넣어 쓴다.
import type { Db } from "../db.ts";

export const reportedByMe = (
  db: Db,
  me: string,
  kind: "POST" | "POST_COMMENT" | "COMMENT" | "TURN" | "GAME",
) => db`select target_id from reports where reporter_id = ${me} and kind = ${kind}`;
