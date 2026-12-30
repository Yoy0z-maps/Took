import { assert, assertEquals as eq } from "@std/assert";
import { exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import { appleRevoker } from "../api/apple.ts";
import { drawing, prepareDatabase, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });

const GONE = "탈퇴한 친구";
const remove = (w: World, user: string, json: object = {}) =>
  w.call(user, "POST", "/me/delete", { json });
const erase = async (w: World, days = 0) => {
  w.now = new Date(w.now.getTime() + days * 86_400_000);
  return (await (await w.internal("/erase-accounts")).json()).erased as number;
};
const isErased = async (user: string) =>
  (await sql`select erased_at from profiles where id = ${user}`)[0].erased_at !== null;
const hasLogin = async (user: string) =>
  (await sql`select 1 from auth.users where id = ${user}`).length === 1;
const png = () => {
  const form = new FormData();
  form.set("file", new File([drawing() as BlobPart], "a.png", { type: "image/png" }));
  return { form };
};

scenario("완성된 릴레이: 내 그림, 댓글, 사진, 로그인은 지우고 친구 것은 남긴다", async (w) => {
  const { group, users } = await w.group(3);
  const phones = [];
  for (const u of users) phones.push(await w.device(u));
  await w.tick(21);
  const order = await w.order(group, users[0]);
  for (const u of order) await w.play(group, u, { answer: "모름" });
  const [{ round_id: round }] = await w.call(order[0], "GET", `/groups/${group}/rounds`);
  for (const u of order.slice(0, 2)) {
    const path = `/rounds/${round}/comments/${crypto.randomUUID()}`;
    await w.call(u, "PUT", path, { expect: 204, json: { text: "하하" } });
    await w.call(u, "PUT", `/rounds/${round}/like`, { expect: 204 });
  }
  await w.call(order[0], "PUT", "/me/avatar", png());
  const before = w.files.size;

  for (const actor_id of order.slice(0, 2)) {
    await sql`insert into auth.audit_log_entries values (${sql.json({ actor_id })})`;
  }

  eq(await remove(w, order[0]), { apple_revoked: false });
  eq((await sql`select payload from auth.audit_log_entries`).length, 1);
  assert(await isErased(order[0]) && !(await hasLogin(order[0])));
  eq(w.files.size, before - 3); // 프로필 사진, 그림, 흐린 그림
  eq((await sql`select 1 from device_tokens where user_id = ${order[0]}`).length, 0);
  eq((await sql`select 1 from notification_outbox where recipient_id = ${order[0]}`).length, 0);

  const { steps, like_count } = await w.call(order[1], "GET", `/rounds/${round}/result`);
  eq(like_count, 1);
  eq([steps[0].nickname, steps[0].drawing_url, steps[0].text], [GONE, null, "지운 그림이에요"]);
  assert(steps[1].drawing_url && steps[1].nickname !== GONE);
  const comments = await w.call(order[1], "GET", `/rounds/${round}/comments`);
  eq(comments.map((c: { user_id: string }) => c.user_id), [order[1]]);
  eq((await w.call(order[1], "GET", `/groups/${group}`)).members.length, 2);

  // 남은 토큰으로 되살릴 수 없다.
  await w.fails(404, order[0], "GET", "/me");
  await w.fails(404, order[0], "PUT", "/me", { json: { nickname: "부활" } });
  await w.fails(409, order[0], "POST", "/groups", { json: { name: "새 그룹" } });
  await w.fails(404, order[0], "GET", `/groups/${group}`);
  await w.fails(409, order[0], "PUT", "/me/avatar", png());
});

scenario("이어 그리는 중인 그림은 릴레이가 끝난 뒤에 지운다", async (w) => {
  const { group, users } = await w.group(4);
  await w.tick(21);
  const order = await w.order(group, users[0]);
  await w.play(group, order[0]);
  await remove(w, order[0]);
  assert(!(await hasLogin(order[0])) && !(await isErased(order[0])));
  eq((await w.current(group, order[1])).steps[0].nickname, GONE);

  // 친구는 그 그림을 보고 이어 그릴 수 있다.
  const { my_turn } = await w.current(group, order[1]);
  const { drawing_url } = await w.call(order[1], "GET", `/turns/${my_turn.turn_id}/input`);
  assert(await w.call(order[1], "GET", drawing_url.replace("/api/v1", "")));
  eq(await erase(w), 0);
  for (const u of order.slice(1)) await w.play(group, u);
  eq(await erase(w), 1);
  eq(await erase(w), 0);
  const [{ round_id }] = await w.call(order[1], "GET", `/groups/${group}/rounds`);
  const { steps } = await w.call(order[1], "GET", `/rounds/${round_id}/result`);
  eq(steps.map((s: { text: string }) => s.text)[0], "지운 그림이에요");
});

scenario("내 차례에 지우면 다음 사람에게 넘어가고 방장도 넘어간다", async (w) => {
  const { group, users } = await w.group(4);
  await w.tick(21);
  await remove(w, users[0]);
  const view = await w.call(users[1], "GET", `/groups/${group}`);
  assert(users.slice(1).includes(view.owner_id));
  assert(view.active && view.active.user_id !== users[0]);
  assert(await isErased(users[0]));
});

scenario("2주가 지나도 멈춰 있는 릴레이는 닫고 지운다", async (w) => {
  const { group, users } = await w.group(3);
  await w.tick(21);
  const order = await w.order(group, users[0]);
  await w.play(group, order[0]);
  await remove(w, order[0]);
  eq(await erase(w, 13), 0);
  eq(await erase(w, 2), 1);
  eq(await w.current(group, order[1]), null);
  eq([...w.files.keys()], []);
  assert((await w.call(order[1], "GET", `/groups/${group}`)).next_open_at);
});

scenario("로그인 계정을 지우지 못하면 예약 작업이 다시 한다", async (w) => {
  const { users } = await w.group(2);
  w.authDown = true;
  await remove(w, users[0]);
  assert(await hasLogin(users[0]));
  await w.fails(404, users[0], "GET", "/me");
  eq(await erase(w), 0);
  w.authDown = false;
  eq(await erase(w), 1);
  assert(!(await hasLogin(users[0])));
});

scenario("닉네임을 정하기 전이나 두 번 눌러도 지워진다", async (w) => {
  const user = crypto.randomUUID();
  await sql`insert into auth.users values (${user})`;
  await remove(w, user);
  await remove(w, user);
  assert(await isErased(user) && !(await hasLogin(user)));
});

scenario("새 게임: 투표가 끝난 뒤 그림을 지우고 표와 친구 그림은 남긴다", async (w) => {
  const { group, users } = await w.group(3);
  await sql`
    insert into game_prompts (mode, category, keyword, difficulty, status, model, prompt_version, job_key)
    values ('BATTLE', '동물', '고양이', 'EASY', 'READY', 'test', 1, 'seed'),
      ('CHALLENGE', '동물', '강아지', 'EASY', 'READY', 'test', 1, 'seed')`;
  for (const u of users) {
    await w.call(u, "PUT", "/me/consent", { json: { terms_version: 1, ai: true } });
  }
  await w.call(users[0], "PUT", `/groups/${group}/games`, {
    json: { games: ["BATTLE", "CHALLENGE"], ai_judge: true },
  });
  w.now = new Date("2026-12-29T09:00:00+09:00");
  await w.runGames();
  const { games } = await w.call(users[0], "GET", `/groups/${group}/games`);
  const [battle, challenge] = games.map((g: { session: { session_id: string } }) =>
    g.session.session_id
  );
  for (const u of users) {
    await w.call(u, "POST", `/games/${battle}/start`);
    await w.call(u, "POST", `/games/${battle}/drawing`, png());
  }
  const line = { color: "#2B2118", width: 28, points: [100, 100, 500, 500] };
  const order = await sql<{ user_id: string }[]>`
    select user_id from game_players where session_id = ${challenge} order by position`;
  for (const { user_id } of order) {
    await w.call(user_id, "POST", `/games/${challenge}/start`);
    await w.call(user_id, "POST", `/games/${challenge}/strokes`, { json: { strokes: [line] } });
  }
  await remove(w, users[0]);
  eq(w.files.size, 3); // 투표 중인 그림은 아직 남긴다
  // 떠난 사람의 그림은 툭AI에게도 보내지 않는다.
  await w.runGames();
  await w.runGames();
  eq((await sql`select 1 from game_ai_reviews`).length, 0);

  await w.runGames(24 * 60);
  eq(await erase(w), 1);
  eq(w.files.size, 2);
  const result = async (game: string) => {
    const { entries } = (await w.call(users[1], "GET", `/games/${game}`)).result;
    return entries.find((e: { user_id: string }) => e.user_id === users[0]);
  };
  eq([(await result(battle)).nickname, (await result(battle)).drawing_url], [GONE, null]);
  eq((await result(challenge)).strokes, []);
});

scenario("Apple 코드는 연결을 끊는 데만 쓴다", async (w) => {
  const { users } = await w.group(2);
  eq(await remove(w, users[0], { apple_code: "abc" }), { apple_revoked: true });
  eq(w.appleCodes, ["abc"]);
});

Deno.test("Apple 연결 끊기: 코드를 토큰으로 바꾼 뒤 취소한다", async () => {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const key = {
    teamId: "TEAM",
    keyId: "KEY",
    privateKey: await exportPKCS8(privateKey),
    clientId: "com.yoy0zmaps.took",
  };
  const calls: [string, URLSearchParams][] = [];
  const post = ((url: string, init: RequestInit) => {
    calls.push([url, init.body as URLSearchParams]);
    return Promise.resolve(Response.json({ refresh_token: "refresh" }));
  }) as typeof fetch;
  eq(await appleRevoker(key, post)("code"), true);
  eq(calls.map(([url]) => new URL(url).pathname), ["/auth/token", "/auth/revoke"]);
  eq([calls[0][1].get("code"), calls[1][1].get("token")], ["code", "refresh"]);
  const { payload, protectedHeader } = await jwtVerify(
    calls[0][1].get("client_secret")!,
    publicKey,
    { issuer: "TEAM", subject: key.clientId, audience: "https://appleid.apple.com" },
  );
  assert(payload.exp && protectedHeader.kid === "KEY");
  const denied = (() => Promise.resolve(Response.json({ error: "x" }, { status: 400 }))) as never;
  eq(await appleRevoker(key, denied)("code"), false);
  eq(await appleRevoker({ ...key, privateKey: "" }, post)("code"), false);
});
