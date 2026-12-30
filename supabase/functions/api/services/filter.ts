// 올리기 전에 거른다. 글은 금칙어로, 그림은 OpenAI의 무료 검사로 확인한다.
import type { Db } from "../db.ts";
import { hasBadWords } from "../domain/badWords.ts";
import { resize } from "../domain/drawing.ts";
import { aiAvailable } from "../domain/games.ts";
import { invalid } from "../errors.ts";
import type { GameAi } from "../gameAi.ts";
import { ERRORS } from "../i18n.ts";
import { FILTER_NOTICE_VERSION } from "./groups.ts";

const IMAGE_SIDE = 512;
export const BLOCKED_DRAWING = "BLOCKED_DRAWING";

export function requireCleanText(text: string) {
  if (hasBadWords(text)) throw invalid(ERRORS.BLOCKED_TEXT, "BLOCKED_TEXT");
}

/**
 * 선정적이거나 잔인한 그림이나 프로필 사진이면 막는다. 그림만 보내고 누구의 것인지는 보내지 않는다.
 * 그림을 거르려고 보낸다는 안내를 본 사람의 것만 보내고, OpenAI를 쓸 수 없는 지역에서는 보내지 않는다.
 * 검사하지 못하면 올리게 둔다. 외부 서비스가 멈췄다고 놀이까지 멈추지 않고, 놓친 것은 신고로 받는다.
 */
export async function requireSafeDrawing(
  db: Db,
  ai: GameAi,
  userId: string,
  zone: string | undefined,
  png: Uint8Array,
) {
  if (zone && !aiAvailable(zone)) return;
  const [agreed] = await db`
    select 1 from profiles
    where id = ${userId} and ai_consent and ai_notice_version >= ${FILTER_NOTICE_VERSION}`;
  if (!agreed) return;
  const unsafe = await ai.isUnsafe(resize(png, IMAGE_SIDE)).catch((e) => {
    console.error("drawing check failed", e instanceof Error ? e.message : e);
    return false;
  });
  if (unsafe) throw invalid(ERRORS.BLOCKED_DRAWING, BLOCKED_DRAWING);
}
