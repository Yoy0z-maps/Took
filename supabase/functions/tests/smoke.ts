// 배포된 함수를 실제 로그인, 저장소, 예약 작업까지 포함해 확인한다.
// API_URL, PUBLISHABLE_KEY, SECRET_KEY, DB_URL이 필요하고, 만든 데이터는 끝나면 지운다.
import { assertEquals as eq } from "@std/assert";
import { createClient } from "@supabase/supabase-js";
import { connect } from "../api/db.ts";
import { drawing } from "./world.ts";

const env = (name: string) => Deno.env.get(name)!;
const url = env("API_URL");
const admin = createClient(url, env("SECRET_KEY"), { auth: { persistSession: false } });
const sql = connect(env("DB_URL"), 1);
const base = `${url}/functions/v1/api/v1`;

const players: { id: string; token: string }[] = [];
let group = "";

async function call(token: string, method: string, path: string, body?: unknown, key?: string) {
  const headers = new Headers({ Authorization: `Bearer ${token}`, "Idempotency-Key": key ?? "" });
  const isForm = body instanceof FormData;
  if (body && !isForm) headers.set("Content-Type", "application/json");
  const started = performance.now();
  const r = await fetch(base + path, {
    method,
    headers,
    body: isForm ? body : body ? JSON.stringify(body) : undefined,
  });
  const json = r.headers.get("content-type")?.includes("json");
  const value = json ? await r.json() : new Uint8Array(await r.arrayBuffer());
  console.log(`${r.status} ${method} ${path} ${Math.round(performance.now() - started)}ms`);
  if (!r.ok) throw new Error(JSON.stringify(value));
  return value;
}

try {
  for (const name of ["하나", "둘"]) {
    const [email, password] = [`smoke-${crypto.randomUUID()}@example.com`, crypto.randomUUID()];
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error) throw error;
    const client = createClient(url, env("PUBLISHABLE_KEY"), { auth: { persistSession: false } });
    const login = await client.auth.signInWithPassword({ email, password });
    if (login.error) throw login.error;
    const token = login.data.session!.access_token;
    players.push({ id: data.user!.id, token });
    await call(token, "PUT", "/me", { nickname: name });
    // 공개 키와 로그인 토큰으로도 테이블을 직접 읽을 수 없어야 한다.
    const direct = await client.from("prompts").select("text");
    eq(direct.data ?? [], []);
    const rpc = await client.rpc("publish_prompts");
    eq(Boolean(rpc.error), true);
  }
  const created = await call(players[0].token, "POST", "/groups", { name: "점검" });
  group = created.id;
  await call(players[1].token, "POST", "/groups/join", { code: created.join_code });
  await sql`update groups set next_open_at = now() where id = ${group}`;
  console.log("예약 작업이 라운드를 열기를 기다리는 중 (최대 80초)");
  let round = null;
  for (let i = 0; i < 40 && !round; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const [row] = await sql`select 1 from rounds where group_id = ${group}`;
    if (row) round = await call(players[0].token, "GET", `/groups/${group}/rounds/current`);
  }
  if (!round) throw new Error("예약 작업이 라운드를 열지 않았습니다.");
  const [first, second] = round.steps.map((s: { user_id: string }) =>
    players.find((p) => p.id === s.user_id)!
  );
  const turnOf = async (token: string) =>
    (await call(token, "GET", `/groups/${group}/rounds/current`)).my_turn.turn_id;

  const form = new FormData();
  form.set("file", new File([drawing(false, 1080, true) as BlobPart], "d.png"));
  const firstTurn = await turnOf(first.token);
  await call(first.token, "POST", `/turns/${firstTurn}/drawing`, form, crypto.randomUUID());
  const view = await call(first.token, "GET", `/groups/${group}/widget`);
  eq([view.state, view.blurred], ["LATEST_DRAWING", true]);
  await call(first.token, "GET", view.drawing_url.replace("/api/v1", ""));
  await call(second.token, "GET", `/drawings/${firstTurn}`);
  const secondTurn = await turnOf(second.token);
  const guess = { text: "모르겠다" };
  await call(second.token, "POST", `/turns/${secondTurn}/text`, guess, crypto.randomUUID());
  eq((await call(first.token, "GET", `/groups/${group}/rounds`)).length, 1);
  console.log("전체 흐름 확인 완료");
} finally {
  const ids = players.map((p) => p.id);
  if (group) {
    const files = await sql<{ image_key: string }[]>`
      select s.image_key from submissions s join turns t on t.id = s.turn_id
      join rounds r on r.id = t.round_id where r.group_id = ${group} and s.kind = 'DRAWING'`;
    const keys = files.flatMap((f) => [`${f.image_key}.png`, `${f.image_key}.blurred.png`]);
    if (keys.length) await admin.storage.from("drawings").remove(keys);
    await sql.begin(async (tx) => {
      const turns = tx`select t.id from turns t join rounds r on r.id = t.round_id
        where r.group_id = ${group}`;
      await tx`delete from submissions where turn_id in (${turns})`;
      await tx`delete from turns where round_id in
        (select id from rounds where group_id = ${group})`;
      await tx`delete from rounds where group_id = ${group}`;
      await tx`delete from group_members where group_id = ${group}`;
      await tx`delete from groups where id = ${group}`;
    });
  }
  if (ids.length) {
    await sql`delete from notification_outbox where recipient_id in ${sql(ids)}`;
    await sql`delete from profiles where id in ${sql(ids)}`;
    for (const id of ids) await admin.auth.admin.deleteUser(id);
  }
  await sql.end();
}
