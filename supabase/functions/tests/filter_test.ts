import { assert, assertEquals as eq } from "@std/assert";
import { decode } from "fast-png";
import { addGamePrompts, drawing, prepareDatabase, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });

const BAD = "아 씨발";
const png = (decorations?: unknown) => {
  const form = new FormData();
  form.set("file", new File([drawing() as BlobPart], "a.png", { type: "image/png" }));
  if (decorations) form.set("decorations", JSON.stringify(decorations));
  return form;
};
const agree = (w: World, user: string, ai_notice = 3) =>
  w.call(user, "PUT", "/me/consent", { json: { ai: true, ai_notice } });
const words = (text: string) => [
  { kind: "TEXT", x: 0.5, y: 0.5, size: 0.1, angle: 0, text, color: "#FFFFFF", fill: false },
];
/** 그림 검사가 부적절하다고 답하고, 받은 그림을 모은다. */
function flagAll(w: World) {
  const seen: Uint8Array[] = [];
  w.ai.isUnsafe = (image) => Promise.resolve(Boolean(seen.push(image)));
  return seen;
}

scenario("닉네임, 그룹 이름, 댓글, 스토리의 글, 추측에서 욕설을 막는다", async (w) => {
  const { group, users } = await w.group(2);
  const [me] = users;
  const blocked = async (method: string, path: string, o: object) =>
    eq(await w.fails(422, me, method, path, o), "BLOCKED_TEXT", path);
  await blocked("PUT", "/me", { json: { nickname: BAD } });
  await blocked("POST", "/groups", { json: { name: BAD } });
  const story = `/stories/${crypto.randomUUID()}`;
  await blocked("PUT", story, { form: png(words(BAD)) });
  eq(w.files.size, 0);
  await w.call(me, "PUT", story, { form: png(words("안녕")), expect: 204 });
  const post = story.replace("stories", "posts");
  await blocked("PUT", `${post}/decorations`, { json: { decorations: words(BAD) } });
  const comment = `comments/${crypto.randomUUID()}`;
  await blocked("PUT", `${post}/${comment}`, { json: { text: BAD } });
  await w.call(me, "PUT", `${post}/${comment}`, { json: { text: "솜씨 발휘했네" }, expect: 204 });

  await w.tick(21);
  const [first, last] = await w.order(group, me);
  await w.play(group, first);
  const refused = await w.play(group, last, { answer: BAD, expect: 422 });
  eq(refused.error.code, "BLOCKED_TEXT");
  await w.play(group, last, { answer: "모르겠다" });
  const [{ round_id }] = await w.call(me, "GET", `/groups/${group}/rounds`);
  await blocked("PUT", `/rounds/${round_id}/${comment}`, { json: { text: BAD } });
});

scenario("제시어에 거르는 말이 들어 있어도 정답은 받는다", async (w) => {
  const { group, users } = await w.group(2);
  await sql`update prompts set text = '시발' where seq = 1`;
  await w.tick(21);
  const [first, last] = await w.order(group, users[0]);
  await w.play(group, first);
  eq((await w.play(group, last, { answer: "시발" })).round_status, "COMPLETED");
});

scenario("부적절한 그림은 저장하지 않고, 고쳐서 다시 낼 수 있다", async (w) => {
  const { group, users } = await w.group(2);
  for (const u of users) await agree(w, u);
  const seen = flagAll(w);
  await w.tick(21);
  const [first] = await w.order(group, users[0]);
  eq((await w.play(group, first, { expect: 422, key: "same-key" })).error.code, "BLOCKED_DRAWING");
  const [a, b] = users;
  await w.call(a, "PUT", `/friends/${b}`);
  await w.call(b, "PUT", `/friends/${a}`);
  for (const path of [`/stories/${crypto.randomUUID()}`, `/people/${b}/portraits/${a}`]) {
    eq(await w.fails(422, a, "PUT", path, { form: png() }), "BLOCKED_DRAWING");
  }
  eq(w.files.size, 0);
  eq(seen.length, 3);
  assert(seen.every((image) => decode(image).width <= 512));

  w.ai.isUnsafe = () => Promise.resolve(false);
  await w.play(group, first, { key: "same-key" });
});

scenario("부적절한 프로필 사진은 막고 쓰던 사진을 그대로 둔다", async (w) => {
  const me = await w.user("가");
  await agree(w, me);
  const { avatar_id } = await w.call(me, "PUT", "/me/avatar", { form: png() });
  const seen = flagAll(w);
  eq(await w.fails(422, me, "PUT", "/me/avatar", { form: png() }), "BLOCKED_DRAWING");
  eq(seen.length, 1);
  eq((await w.call(me, "GET", "/me")).avatar_id, avatar_id);
  eq([...w.files.keys()], [`avatars/${avatar_id}.png`]);
});

scenario("검사하지 못하면 그림을 받는다", async (w) => {
  const me = await w.user("가");
  await agree(w, me);
  w.ai.isUnsafe = () => Promise.reject(new Error("down"));
  await w.call(me, "PUT", `/stories/${crypto.randomUUID()}`, { form: png(), expect: 204 });
});

scenario("안내를 본 사람의 그림만, OpenAI를 쓸 수 있는 곳에서만 보낸다", async (w) => {
  const me = await w.user("가");
  const seen = flagAll(w);
  const post = async (expect: number, zone?: string) => {
    const headers = zone ? { "X-Took-Time-Zone": zone } : undefined;
    const path = `/stories/${crypto.randomUUID()}`;
    await w.call(me, "PUT", path, { form: png(), headers, expect });
    return seen.length;
  };
  const due = async () => {
    const account = await w.call(me, "GET", "/me");
    return [account.ai_notice_due, account.filter_notice_due];
  };
  eq(await due(), [true, true]);
  eq(await post(204), 0);
  await agree(w, me, 2); // 예전 앱은 안내 화면에 갇히지 않는다
  eq(await due(), [false, true]);
  eq(await post(204), 0);
  await agree(w, me);
  eq(await due(), [false, false]);
  eq(await post(204, "Asia/Shanghai"), 0);
  eq(await post(422, "Asia/Seoul"), 1);
  await w.call(me, "PUT", "/me/consent", { json: { ai: false } });
  eq(await due(), [false, false]);
  eq(await post(204), 1);
});

for (const mode of ["BATTLE", "CHALLENGE"] as const) {
  scenario(`시간을 재는 게임에서 그림이 걸리면 다시 시작할 수 있다: ${mode}`, async (w) => {
    const { group, users } = await w.group(3);
    for (const u of users) await agree(w, u);
    await addGamePrompts(sql, mode);
    await w.call(users[0], "PUT", `/groups/${group}/games`, {
      json: { games: [mode], ai_judge: false },
    });
    w.now = new Date("2026-12-29T09:00:00+09:00");
    await w.runGames();
    const { games } = await w.call(users[0], "GET", `/groups/${group}/games`);
    const game = `/games/${games[0].session.session_id}`;
    const views = await Promise.all(users.map((u) => w.call(u, "GET", game)));
    const me = users[views.findIndex((v) => v.me.status === "ACTIVE")];
    const line = [{ color: "#FF0000", width: 10, points: [100, 100, 900, 900] }];
    const [path, work] = mode === "BATTLE"
      ? [`${game}/drawing`, () => ({ form: png() })]
      : [`${game}/strokes`, () => ({ json: { strokes: line } })];
    flagAll(w);
    await w.call(me, "POST", `${game}/start`);
    eq(await w.fails(422, me, "POST", path, work()), "BLOCKED_DRAWING");
    const { me: mine } = await w.call(me, "GET", game);
    eq([mine.status, mine.started], ["ACTIVE", false]);
    w.ai.isUnsafe = () => Promise.resolve(false);
    w.now = new Date(w.now.getTime() + 10 * 60_000);
    eq(await w.fails(409, me, "POST", path, work()), "NOT_STARTED");
    await w.call(me, "POST", `${game}/start`);
    eq((await w.call(me, "POST", path, work())).me.status, "SUBMITTED");
  });
}
