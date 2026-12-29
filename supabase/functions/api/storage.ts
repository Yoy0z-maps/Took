import { createClient } from "@supabase/supabase-js";

export interface DrawingStore {
  put(key: string, png: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

/** 비공개 버킷. 앱은 이 함수를 거쳐 권한 확인을 받은 뒤에만 그림을 받는다. */
export function supabaseStore(url: string, secretKey: string): DrawingStore {
  const bucket = createClient(url, secretKey, { auth: { persistSession: false } })
    .storage.from("drawings");
  return {
    async put(key, png) {
      const { error } = await bucket.upload(key, png, { contentType: "image/png", upsert: true });
      if (error) throw error;
    },
    async get(key) {
      const { data, error } = await bucket.download(key);
      if (error) throw error;
      return new Uint8Array(await data.arrayBuffer());
    },
    async remove(key) {
      const { error } = await bucket.remove([key]);
      if (error) throw error;
    },
  };
}
