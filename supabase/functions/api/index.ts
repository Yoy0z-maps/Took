import { createApp } from "./app.ts";
import { supabaseAuth } from "./auth.ts";
import { connect } from "./db.ts";
import { expoPush } from "./expoPush.ts";
import { askOpenAI } from "./services/prompts.ts";
import { supabaseStore } from "./storage.ts";

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} 환경 변수가 없습니다.`);
  return value;
}

/** 새 방식의 비밀 키를 우선 쓰고, 없으면 예전 service_role 키를 쓴다. 둘 다 Supabase가 넣어 준다. */
function secretKey(): string {
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  return keys.default ?? env("SUPABASE_SERVICE_ROLE_KEY");
}

const url = env("SUPABASE_URL");
const app = createApp({
  sql: connect(env("SUPABASE_DB_URL")),
  store: supabaseStore(url, secretKey()),
  verifyToken: supabaseAuth(url),
  askLlm: askOpenAI(
    Deno.env.get("OPENAI_API") ?? "",
    Deno.env.get("PROMPT_MODEL") ?? "gpt-6.2-sol",
  ),
  // 주소는 로컬 테스트에서만 바꾼다. 접근 토큰은 Expo에서 강화된 푸시 보안을 켰을 때만 필요하다.
  push: expoPush(
    Deno.env.get("EXPO_PUSH_URL") ?? "https://exp.host/--/api/v2/push",
    Deno.env.get("EXPO_ACCESS_TOKEN"),
  ),
  cronSecret: Deno.env.get("CRON_SECRET") ?? "",
  now: () => new Date(),
  random: Math.random,
});

Deno.serve(app.fetch);
