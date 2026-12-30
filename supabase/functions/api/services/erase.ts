// 끝난 게임의 기록에서 한 사람의 그림과 글을 지운다. 자리는 남기고 content_hash를 비워 지웠다고 표시한다.
// 파일부터 지우므로, 중간에 실패해도 다시 부르면 마저 지워진다.
import type { Db } from "../db.ts";
import { ERASED } from "../i18n.ts";
import type { DrawingStore } from "../storage.ts";

export async function eraseRelayWork(db: Db, store: DrawingStore, turnId: string) {
  const [work] = await db<{ image_key: string | null }[]>`
    select image_key from submissions where turn_id = ${turnId} and content_hash <> ''`;
  if (!work) return;
  if (work.image_key) {
    await store.remove(`${work.image_key}.png`);
    await store.remove(`${work.image_key}.blurred.png`);
  }
  await db`
    update submissions set kind = 'TEXT', image_key = null, content_hash = '',
      body = ${ERASED[work.image_key ? "drawing" : "text"].ko}
    where turn_id = ${turnId}`;
}

export async function eraseGameDrawing(db: Db, store: DrawingStore, submissionId: string) {
  const [work] = await db<{ image_key: string | null }[]>`
    select image_key from game_submissions where id = ${submissionId} and content_hash <> ''`;
  if (!work) return;
  if (work.image_key) await store.remove(work.image_key);
  await db`
    update game_submissions set image_key = null, strokes = '[]', content_hash = ''
    where id = ${submissionId}`;
}
