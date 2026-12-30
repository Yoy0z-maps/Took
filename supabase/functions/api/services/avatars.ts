// 프로필 사진. 사진, 새 그림, 예전 그림 모두 앱이 작은 PNG로 만들어 보낸다.
import type { Db } from "../db.ts";
import { type Drawing } from "../domain/drawing.ts";
import { notFound } from "../errors.ts";
import type { DrawingStore } from "../storage.ts";
import { requireProfile } from "./groups.ts";

const keyOf = (avatarId: string) => `avatars/${avatarId}.png`;

/** 사진을 바꾸거나(image) 지운다(null). 쓰지 않게 된 파일은 남기지 않는다. */
export async function setAvatar(
  db: Db,
  store: DrawingStore,
  userId: string,
  image: Drawing | null,
) {
  await requireProfile(db, userId);
  const avatarId = image && crypto.randomUUID();
  // processDrawing이 다시 인코딩하면서 사진의 위치 정보 같은 메타데이터가 사라진다.
  if (avatarId) await store.put(keyOf(avatarId), image.original);
  const [{ old }] = await db<{ old: string | null }[]>`
    with before as (select id, avatar_id from profiles where id = ${userId} for update)
    update profiles p set avatar_id = ${avatarId} from before
    where p.id = before.id returning before.avatar_id as old`;
  if (old) await removeAvatarFile(store, old);
}

export const removeAvatarFile = (store: DrawingStore, avatarId: string) =>
  store.remove(keyOf(avatarId)).catch((e) => console.error("avatar cleanup failed", avatarId, e));

/** 추측할 수 없는 ID를 아는 로그인한 사람만 받는다. ID는 같은 그룹의 응답에만 들어 있다. */
export async function avatarKey(db: Db, avatarId: string): Promise<string> {
  const [found] = await db`select 1 from profiles where avatar_id = ${avatarId}`;
  if (!found) throw notFound();
  return keyOf(avatarId);
}
