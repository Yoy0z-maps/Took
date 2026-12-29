import { assert, assertEquals as eq, assertRejects } from "@std/assert";
import { decode } from "fast-png";
import { drawing, prepareDatabase, PROMPTS, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });

for (const size of [2, 3, 4, 5]) {
  scenario(`${size}인 릴레이 완주`, async (w) => {
    const { group, users } = await w.group(size);
    eq(await w.tick(), 0); // 만든 날에는 시작하지 않는다
    eq(await w.tick(21), 1); // 다음 날 09:00
    const order = await w.order(group, users[0]);
    eq([...order].sort(), [...users].sort());
    for (const [i, user] of order.entries()) {
      const turn = (await w.current(group, user)).my_turn;
      const given = await w.call(user, "GET", `/turns/${turn.turn_id}/input`);
      eq(given.text === PROMPTS[0], i === 0);
      const last = i === size - 1;
      eq([turn.role, given.kind], [last ? "GUESS" : "DRAW", i ? "DRAWING" : "PROMPT"]);
      await w.play(group, user, { answer: PROMPTS[0] });
    }
    const [done] = await w.call(users[0], "GET", `/groups/${group}/rounds`);
    eq(done.guessed_correctly, true);
    const result = await w.call(users[0], "GET", `/rounds/${done.round_id}/result`);
    eq([result.prompt, result.steps.length], [PROMPTS[0], size]);
    const turns = await w.pushes("YOUR_TURN");
    eq(turns.length, size);
    const all = [...turns, ...(await w.pushes("ROUND_COMPLETED"))];
    assert(!JSON.stringify(all.map((p) => p.payload)).includes(PROMPTS[0]));
  });
}

scenario("완성해야 다음 날 다음 제시어가 열린다", async (w) => {
  const { group, users } = await w.group(2);
  await w.tick(21);
  const [first, second] = await w.order(group, users[0]);
  await w.play(group, first);
  eq(await w.tick(72), 0); // 며칠이 지나도 같은 제시어
  eq((await w.current(group, second)).prompt_seq, 1);
  await w.play(group, second); // 09:00에 완성
  eq(await w.tick(14), 0); // 같은 날 23:00
  eq(await w.tick(10), 1); // 다음 날 09:00
  eq((await w.current(group, second)).prompt_seq, 2);
});

scenario("그룹은 만든 날의 공통 제시어에서 시작한다", async (w) => {
  const old = await w.group(2);
  await w.tick(48);
  const [a, b] = [await w.group(2), await w.group(2)];
  await w.tick(24);
  eq((await w.current(old.group, old.users[0])).prompt_seq, 1);
  eq((await w.current(a.group, a.users[0])).prompt_seq, 3);
  eq((await w.current(b.group, b.users[0])).prompt_seq, 3);
});

scenario("늦게 가입하면 그룹의 진도를 따른다", async (w) => {
  const { group, users, code } = await w.group(2);
  await w.tick(21);
  for (const u of await w.order(group, users[0])) await w.play(group, u);
  await w.tick(24);
  const late = await w.user("늦은친구");
  await w.call(late, "POST", "/groups/join", { json: { code: code.toLowerCase() } });
  let now = await w.current(group, late);
  eq([now.prompt_seq, now.my_turn], [2, null]); // 이번 회차는 구경
  eq(await w.call(late, "GET", `/groups/${group}/rounds`), []); // 가입 전 기록은 안 보인다
  for (const u of await w.order(group, users[0])) await w.play(group, u);
  await w.tick(24);
  now = await w.current(group, late);
  eq(now.prompt_seq, 3);
  assert(now.my_turn);
});

scenario("코드 가입 규칙과 여러 그룹", async (w) => {
  const { group, users, code } = await w.group(5);
  const extra = await w.user("여섯째");
  const join = { json: { code } };
  eq(await w.fails(409, extra, "POST", "/groups/join", join), "GROUP_FULL");
  await w.call(users[1], "POST", "/groups/join", join); // 이미 멤버면 성공
  await w.fails(404, extra, "GET", `/groups/${group}`);
  await w.fails(403, users[1], "POST", `/groups/${group}/join-code`);
  await w.call(users[0], "POST", `/groups/${group}/join-code`);
  await w.call(users[1], "DELETE", `/groups/${group}/members/${users[1]}`, { expect: 204 });
  eq(await w.fails(404, extra, "POST", "/groups/join", join), "INVALID_JOIN_CODE");
  await w.call(users[0], "POST", "/groups", { expect: 201, json: { name: "둘째 그룹" } });
  eq((await w.call(users[0], "GET", "/groups")).length, 2);
});

scenario("동시에 가입해도 5명을 넘지 않는다", async (w) => {
  const { code } = await w.group(4);
  const extras = [];
  for (let i = 0; i < 4; i++) extras.push(await w.user(`동시${i}`));
  const responses = await Promise.all(
    extras.map((u) => w.request(u, "POST", "/groups/join", { json: { code } })),
  );
  eq(responses.map((r) => r.status).sort(), [200, 409, 409, 409]);
});

scenario("예약 작업: 혼자면 열지 않고, 동시에 돌아도 한 번만, 비밀값 필요", async (w) => {
  await w.group(1);
  await w.group(3);
  w.now = new Date(w.now.getTime() + 120 * 3_600_000);
  const opened = await Promise.all([w.tick(), w.tick(), w.tick(), w.tick()]);
  eq(opened.reduce((a, b) => a + b), 1);
  eq((await w.internal("/open-rounds", "wrong")).status, 404);
});

scenario("제시어가 없으면 기다렸다가 배포 직후 열린다", async (w) => {
  await w.group(2);
  await sql`delete from prompts`;
  eq(await w.tick(24), 0);
  await sql`insert into prompts (text, difficulty, status) values ('컵', 'EASY', 'APPROVED')`;
  await sql`select * from publish_prompts()`;
  eq(await w.tick(), 1);
});

scenario("재시도와 잘못된 차례", async (w) => {
  const { group, users } = await w.group(2);
  await w.tick(21);
  const [first, second] = await w.order(group, users[0]);
  eq((await w.play(group, second, { expect: 409 })).error.code, "TURN_NOT_ACTIVE");
  const turn = (await w.current(group, second)).my_turn.turn_id;
  await w.fails(404, first, "GET", `/turns/${turn}/input`);
  await w.fails(409, second, "GET", `/turns/${turn}/input`);
  const key = crypto.randomUUID();
  await w.play(group, first, { key });
  await w.play(group, first, { key }); // 같은 요청 재시도
  eq((await w.play(group, first, { expect: 409 })).error.code, "ALREADY_SUBMITTED");
  eq((await w.pushes("YOUR_TURN")).length, 2);
  const send = () =>
    w.request(second, "POST", `/turns/${turn}/text`, {
      json: { text: "추측" },
      headers: { "Idempotency-Key": crypto.randomUUID() },
    });
  const statuses = (await Promise.all([send(), send(), send()])).map((r) => r.status);
  eq(statuses.sort(), [200, 409, 409]);
  eq((await w.pushes("ROUND_COMPLETED")).length, 2);
});

scenario("예전 글 릴레이는 그림으로 이어지고 기록은 남는다", async (w) => {
  const { group, users } = await w.group(4);
  await w.tick(21);
  const [a, b, c, d] = await w.order(group, users[0]);
  await sql`update turns set role = 'HINT' where user_id = ${a}`;
  await sql`update turns set role = 'DESCRIBE' where user_id = ${c}`;
  await sql.unsafe(
    await Deno.readTextFile(
      new URL("../../migrations/20261229000700_drawing_relay.sql", import.meta.url),
    ),
  );
  for (const user of [a, b, c]) {
    eq((await w.current(group, user)).my_turn.role, "DRAW");
    await w.play(group, user);
  }
  await w.play(group, d);
  await sql`update turns set role = 'DESCRIBE' where user_id = ${c}`;
  await sql`update submissions set kind = 'TEXT', body = '초록 식물', image_key = null
    where turn_id = (select id from turns where user_id = ${c})`;
  const [done] = await w.call(d, "GET", `/groups/${group}/rounds`);
  const { steps } = await w.call(d, "GET", `/rounds/${done.round_id}/result`);
  eq([steps[2].role, steps[2].text, steps[2].drawing_url], ["DESCRIBE", "초록 식물", null]);
});

scenario("잘못된 제출을 거부한다", async (w) => {
  const { group, users } = await w.group(3);
  await w.tick(21);
  const [first, second] = await w.order(group, users[0]);
  await w.play(group, first);
  const turn = (await w.current(group, second)).my_turn.turn_id;
  const reject = async (png: Uint8Array) =>
    (await w.draw(second, turn, png, { expect: 422 })).error.code;
  eq(await reject(drawing(true)), "EMPTY_DRAWING");
  eq(await reject(new TextEncoder().encode("그림이 아님".repeat(10))), "VALIDATION_ERROR");
  eq(await reject(drawing().slice(0, 60)), "VALIDATION_ERROR");
  eq(await reject(drawing(false, 1200)), "VALIDATION_ERROR");
  // 그림 차례에는 글을 낼 수 없다.
  const text = { json: { text: "선인장" }, headers: { "Idempotency-Key": "12345678" } };
  eq(await w.fails(409, second, "POST", `/turns/${turn}/text`, text), "ROLE_MISMATCH");
  eq((await w.current(group, second)).my_turn.status, "ACTIVE");
});

scenario("툭!", async (w) => {
  const { group, users } = await w.group(3);
  const path = `/groups/${group}/nudge`;
  eq(await w.fails(409, users[0], "POST", path), "NO_ACTIVE_TURN");
  await w.tick(21);
  const [first, second, third] = await w.order(group, users[0]);
  eq(await w.fails(409, first, "POST", path), "CANNOT_NUDGE_SELF");
  eq(await w.fails(409, second, "POST", path), "NUDGE_TOO_SOON");
  await w.tick(1);
  await w.call(second, "POST", path);
  eq(await w.fails(409, second, "POST", path), "NUDGE_TOO_SOON");
  await w.call(third, "POST", path); // 다른 사람은 따로 찌를 수 있다
  const sent = await w.pushes("NUDGE");
  eq(sent.map((p) => p.recipient_id), [first, first]);
  assert(sent[0].payload.body.includes(w.names.get(second)!));
  await w.fails(404, await w.user("남"), "POST", path);
});

scenario("위젯 상태와 블러", async (w) => {
  const { group, users } = await w.group(4);
  const widget = (u: string) => w.call(u, "GET", `/groups/${group}/widget`);
  eq((await widget(users[0])).state, "IDLE");
  await w.tick(21);
  const [a, b, c, d] = await w.order(group, users[0]);
  eq((await widget(a)).text, PROMPTS[0]);
  const waiting = await widget(b);
  eq([waiting.state, waiting.active_nickname], ["WAITING", w.names.get(a)!]);
  assert(!JSON.stringify(waiting).includes(PROMPTS[0]));

  await w.play(group, a);
  const mine = await widget(a);
  eq([mine.state, mine.blurred], ["LATEST_DRAWING", true]);
  eq([(await widget(b)).state, (await widget(b)).blurred], ["MY_TURN", false]);
  await w.play(group, b);
  eq([(await widget(c)).state, (await widget(c)).drawing_by], ["MY_TURN", w.names.get(b)!]);
  const seen = await widget(d);
  eq([seen.state, seen.drawing_by, seen.blurred], ["LATEST_DRAWING", w.names.get(b)!, true]);
  assert(seen.nudge_available_at);
  const blurred = seen.drawing_url.replace("/api/v1", "");
  const original = blurred.replace("/blurred", "");
  eq(decode(await w.call(d, "GET", blurred)).width, 6);
  await w.fails(404, d, "GET", original); // 원본은 받을 수 없다
  await w.fails(404, await w.user("남"), "GET", blurred);

  await w.play(group, c);
  await w.play(group, d);
  const done = await widget(b);
  eq([done.state, done.drawing_by, done.blurred], ["COMPLETED", w.names.get(c)!, false]);
  eq(decode(await w.call(d, "GET", original)).width, 200); // 완성되면 모두 원본을 본다
  await w.fails(404, d, "GET", blurred);
});

scenario("완성 전에는 아무것도 새지 않는다", async (w) => {
  const { group, users } = await w.group(3);
  await w.tick(21);
  for (const user of (await w.order(group, users[0])).slice(1)) {
    const view = await w.current(group, user);
    const raw = JSON.stringify(view);
    assert(!raw.includes(PROMPTS[0]));
    await w.fails(409, user, "GET", `/rounds/${view.round_id}/result`);
  }
});

scenario("차례인 사람이 나가면 이어서 진행한다", async (w) => {
  const { group, users } = await w.group(4);
  await w.tick(21);
  const [a, b, c, d] = await w.order(group, users[0]);
  await w.play(group, a);
  await w.call(b, "DELETE", `/groups/${group}/members/${b}`, { expect: 204 });
  const { role, status } = (await w.current(group, c)).my_turn;
  eq([role, status], ["DRAW", "ACTIVE"]);
  await w.play(group, c);
  await w.play(group, d);
  eq((await w.call(a, "GET", `/groups/${group}/rounds`)).length, 1);
  await w.fails(404, b, "GET", `/groups/${group}`);
});

scenario("완성할 수 없으면 같은 제시어로 다시 시작한다", async (w) => {
  const { group, users, code } = await w.group(2);
  await w.tick(21);
  const [first, second] = await w.order(group, users[0]);
  await w.call(second, "DELETE", `/groups/${group}/members/${second}`, { expect: 204 });
  eq(await w.current(group, first), null);
  eq(await w.tick(48), 0);
  const friend = await w.user("새친구");
  await w.call(friend, "POST", "/groups/join", { json: { code } });
  eq(await w.tick(24), 1);
  eq((await w.current(group, first)).prompt_seq, 1);
  eq(await w.order(group, first), [first, friend]); // 제시어를 본 사람은 추측을 맡지 않는다
});

scenario("제시어 생성, 검수, 배포", async (w) => {
  w.candidates = [
    ...["컵", "배", "문", "별"].map((text) => ({ text, difficulty: "EASY" as const })),
    ...["졸린 곰", "화난 무", "큰 별"].map((text) => ({ text, difficulty: "NORMAL" as const })),
  ].map((c) => ({ ...c, aliases: ["다른 말"] }));
  eq(await (await w.internal("/generate-prompts")).json(), { created: 7 });
  eq((await sql`select * from publish_prompts()`).length, 0); // 검수 전에는 배포되지 않는다
  await sql`update prompts set status = 'APPROVED' where text in ('배', '졸린 곰')`;
  await sql`update prompts set status = 'REJECTED' where text = '컵'`;
  await sql`select * from publish_prompts()`;
  const published = await sql`select text, seq from prompts where seq > 3 order by seq`;
  eq(published.map((p) => [p.text, p.seq]), [["졸린 곰", 4], ["배", 5]]);
  await assertRejects(async () =>
    await sql`insert into prompts (text, difficulty)
    values ('졸린곰', 'NORMAL')`
  ); // 띄어쓰기만 다른 중복
});

scenario("로그인과 잘못된 요청", async (w) => {
  const r = await w.app.request("http://test/api/v1/groups");
  eq(r.status, 401);
  await w.fails(401, "nope", "GET", "/groups");
  const user = await w.user("나");
  await w.fails(404, user, "GET", "/groups/not-a-uuid");
  await w.fails(422, user, "POST", "/groups", { json: { name: "  " } });
  await w.fails(404, user, "GET", "/nothing");
});

/** 마지막 사람이 답할 차례인 릴레이. 모두 지금 안내에 동의했다. */
async function guessing(w: World, zone?: string) {
  const { group, users } = await w.group(2, [], zone);
  for (const u of users) {
    await w.call(u, "PUT", "/me/consent", { json: { terms_version: 1, ai: true, ai_notice: 2 } });
  }
  await w.tick(48);
  const [first, last] = await w.order(group, users[0]);
  await w.play(group, first);
  const asked: [string[], string][] = [];
  w.ai.accepts = (answers, guess) => Promise.resolve(Boolean(asked.push([answers, guess])));
  const result = async (answer: string) => {
    await w.play(group, last, { answer });
    const [round] = await w.call(last, "GET", `/groups/${group}/rounds`);
    return [round.guessed_correctly, round.guess_close];
  };
  return { group, users, last, asked, result };
}

scenario(
  "똑같지 않은 답은 툭AI에게 물어 비슷하면 정답으로 하고, 비슷해서 맞았다고 알린다",
  async (w) => {
    const { asked, result } = await guessing(w);
    eq(await result(" 가시  식물 "), [true, true]);
    eq(asked, [[["선인장"], "가시 식물"]]);
  },
);

scenario("똑같은 답은 툭AI에게 묻지 않는다", async (w) => {
  const { asked, result } = await guessing(w);
  eq(await result("선인장!"), [true, false]);
  eq(asked.length, 0);
});

for (
  const [why, accepts] of [
    ["아니라고 해도", () => Promise.resolve(false)],
    ["실패해도", () => Promise.reject(new Error("timeout"))],
  ] as const
) {
  scenario(`툭AI가 ${why} 릴레이는 틀린 답으로 끝난다`, async (w) => {
    const { result } = await guessing(w);
    w.ai.accepts = accepts;
    eq(await result("고양이"), [false, false]);
  });
}

const consent = (w: World, user: string, json: Record<string, unknown>) =>
  w.call(user, "PUT", "/me/consent", { json });
for (
  const [why, zone, turnOff] of [
    ["동의를 거둔 사람", undefined, (w, _, user) => consent(w, user, { ai: false })],
    [
      "그림만 보낸다고 알린 예전 앱을 쓰는 사람",
      undefined,
      (w, _, user) => consent(w, user, { ai: true }),
    ],
    [
      "툭AI를 끈 그룹",
      undefined,
      (_, group) => sql`update groups set ai_judge = false where id = ${group}`,
    ],
    ["중국 본토의 그룹", "Asia/Shanghai", () => null],
    ["홍콩의 그룹", "Asia/Hong_Kong", () => null],
    ["마카오의 그룹", "Asia/Macau", () => null],
  ] as [string, string | undefined, (w: World, group: string, user: string) => unknown][]
) {
  scenario(`${why}: 적은 답을 툭AI에게 보내지 않는다`, async (w) => {
    const { group, last, asked, result } = await guessing(w, zone);
    await turnOff(w, group, last);
    eq(await result("가시 식물"), [false, false]);
    eq(asked.length, 0);
  });
}

scenario("자기 차례가 아닌 사람의 답은 툭AI에게 보내지 않는다", async (w) => {
  const { group, users, last, asked } = await guessing(w);
  const { turn_id } = (await w.current(group, last)).my_turn;
  const other = users.find((u) => u !== last)!;
  const headers = { "Idempotency-Key": crypto.randomUUID() };
  await w.fails(404, other, "POST", `/turns/${turn_id}/text`, { headers, json: { text: "가시" } });
  eq(asked.length, 0);
});

Deno.test({ name: "정리", fn: () => sql.end() });
