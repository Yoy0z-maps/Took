import { assert, assertEquals as eq } from "@std/assert";
import { expoPush } from "../api/expoPush.ts";
import { prepareDatabase, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });
const count = { sent: 0, skipped: 0, retrying: 0, failed: 0 };

/** 두 명이 기기를 하나씩 등록했고 첫 라운드가 막 열린 상태. */
async function started(w: World) {
  const { group, users } = await w.group(2);
  const tokens = new Map<string, string>();
  for (const u of users) tokens.set(u, await w.device(u));
  await w.tick(21);
  const [first, second] = await w.order(group, users[0]);
  return { group, first, second, tokenOf: (u: string) => tokens.get(u)! };
}

scenario("차례와 완성 푸시를 받을 사람의 기기에 한 번만 보낸다", async (w) => {
  const { group, first, second, tokenOf } = await started(w);
  eq(await w.deliver(), { ...count, sent: 1 });
  eq(w.sent, [{
    to: tokenOf(first),
    title: "우리",
    body: "지금 네 차례야! 친구에게 재미를 툭!",
    data: { url: `took://groups/${group}` },
  }]);
  eq(await w.deliver(5), count);
  await w.play(group, first);
  await w.deliver();
  eq(w.sent.at(-1)!.to, tokenOf(second));
  await w.play(group, second);
  eq(await w.deliver(), { ...count, sent: 2 });
  eq(w.sent.length, 4);
});

scenario("동시에 돌아도 같은 푸시를 두 번 보내지 않는다", async (w) => {
  await started(w);
  await Promise.all([w.deliver(), w.deliver(), w.deliver()]);
  eq(w.sent.length, 1);
});

scenario("이미 끝난 차례의 툭!은 보내지 않는다", async (w) => {
  const { group, first, second } = await started(w);
  await w.deliver();
  await w.tick(2);
  await w.call(second, "POST", `/groups/${group}/nudge`);
  await w.play(group, first);
  eq(await w.deliver(), { ...count, sent: 1, skipped: 1 }); // 다음 사람의 차례 알림만
  assert(!w.sent.some((m) => m.body.includes("기다리고")));
});

scenario("나간 멤버와 하루가 지난 알림은 보내지 않는다", async (w) => {
  const { group, first, second } = await started(w);
  await w.play(group, first);
  await w.play(group, second);
  await w.call(second, "DELETE", `/groups/${group}/members/${second}`, { expect: 204 });
  eq(await w.deliver(), { ...count, sent: 1, skipped: 3 });
  await w.sql`update notification_outbox set status = 'PENDING', next_attempt_at = created_at`;
  eq(await w.deliver(24 * 60), { ...count, skipped: 4 });
});

scenario("알림은 처음에 켜져 있고, 끈 그룹의 알림만 그 사람에게 보내지 않는다", async (w) => {
  const { group, first, second } = await started(w);
  const notify = async (u: string) => (await w.call(u, "GET", `/groups/${group}`)).notify;
  eq(await notify(first), true);
  eq(
    (await w.call(first, "PUT", `/groups/${group}/notify`, { json: { on: false } })).notify,
    false,
  );
  eq(await notify(second), true);
  eq(await w.deliver(), { ...count, skipped: 1 });
  await w.play(group, first);
  eq(await w.deliver(), { ...count, sent: 1 }); // 다른 사람은 그대로 받는다
  await w.call(first, "PUT", `/groups/${group}/notify`, { json: { on: true } });
  await w.play(group, second);
  eq(await w.deliver(), { ...count, sent: 2 });

  const path = `/groups/${group}/notify`;
  eq(await w.fails(422, first, "PUT", path, { json: { on: "no" } }), "VALIDATION_ERROR");
  await w.fails(404, await w.user("남"), "PUT", path, { json: { on: false } });
  await w.call(first, "PUT", path, { json: { on: false } });
  await w.call(first, "DELETE", `/groups/${group}/members/${first}`, { expect: 204 });
  const { join_code } = await w.call(second, "GET", `/groups/${group}`);
  eq((await w.call(first, "POST", "/groups/join", { json: { code: join_code } })).notify, true);
});

scenario("Expo가 멈추면 간격을 늘려 다시 보내고, 계속 실패하면 그만둔다", async (w) => {
  await started(w);
  w.pushDown = true;
  eq(await w.deliver(), { ...count, retrying: 1 });
  eq(await w.deliver(), count); // 아직 다시 시도할 때가 아니다
  w.pushDown = false;
  eq(await w.deliver(1), { ...count, sent: 1 });

  await w.sql`update notification_outbox set status = 'PENDING', attempts = 0,
    next_attempt_at = created_at`;
  w.pushDown = true;
  for (const wait of [0, 1, 2, 4, 8]) eq(await w.deliver(wait), { ...count, retrying: 1 });
  eq(await w.deliver(16), { ...count, failed: 1 });
});

scenario("앱을 지운 기기는 티켓이나 영수증을 보고 정리한다", async (w) => {
  const { first, tokenOf } = await started(w);
  const second = await w.device(first);
  w.tickets.set(tokenOf(first), "DeviceNotRegistered");
  w.receipts.set(second, "DeviceNotRegistered");
  const left = async () =>
    (await w.sql`select token from device_tokens where user_id = ${first}`).map((r) => r.token);
  eq(await w.deliver(), { ...count, sent: 1 }); // 다른 기기로는 갔다
  eq(await left(), [second]);
  await w.deliver(14);
  eq(await left(), [second]);
  await w.deliver(1);
  eq(await left(), []);
  eq((await w.sql`select * from push_tickets`).length, 0);
});

scenario("기기는 마지막에 로그인한 사람의 것이고, 로그아웃하면 지운다", async (w) => {
  const [a, b] = [await w.user("가"), await w.user("나")];
  const token = await w.device(a);
  const owners = async () => (await w.sql`select user_id from device_tokens`).map((r) => r.user_id);
  await w.call(b, "PUT", "/me/device", { expect: 204, json: { token } });
  eq(await owners(), [b]);
  await w.call(a, "DELETE", "/me/device", { expect: 204, json: { token } }); // 남의 기기
  eq(await owners(), [b]);
  await w.call(b, "DELETE", "/me/device", { expect: 204, json: { token } });
  eq(await owners(), []);
  eq(await w.fails(422, a, "PUT", "/me/device", { json: { token: "abc" } }), "VALIDATION_ERROR");
  for (let i = 0; i < 12; i++) await w.device(a);
  eq((await owners()).length, 10);
  eq((await w.internal("/send-pushes", "wrong")).status, 404);
});

Deno.test("Expo 요청 형식과 응답 해석", async () => {
  const seen: { path: string; auth: string | null; body: unknown }[] = [];
  let status = 200;
  const server = Deno.serve({ port: 0, onListen: () => {} }, async (r) => {
    const path = new URL(r.url).pathname;
    seen.push({ path, auth: r.headers.get("authorization"), body: await r.json() });
    const data = path === "/getReceipts"
      ? { t1: { status: "error", details: { error: "DeviceNotRegistered" } } }
      : [{ status: "ok", id: "t1" }, { status: "error", message: "이상함" }];
    return Response.json({ data }, { status });
  });
  const service = expoPush(`http://127.0.0.1:${server.addr.port}`, "secret");
  const push = { to: "x", title: "우리", body: "툭!", data: { url: "took://groups/1" } };
  eq(await service.send([push, push]), [{ id: "t1", error: undefined }, {
    id: undefined,
    error: "이상함",
  }]);
  const extra = { sound: "default", priority: "high", channelId: "default", ttl: 86400 };
  eq(seen[0], {
    path: "/send",
    auth: "Bearer secret",
    body: [{ ...push, ...extra }, { ...push, ...extra }],
  });
  eq((await service.receipts(["t1", "t2"])).get("t1")!.error, "DeviceNotRegistered");
  eq(seen[1].body, { ids: ["t1", "t2"] });
  status = 503;
  const failed = await service.send([push]).then(() => false, () => true);
  assert(failed);
  await server.shutdown();
});
