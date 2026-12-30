import { assert, assertEquals as eq } from "@std/assert";
import { addGamePrompts, drawing, prepareDatabase, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });

interface Shown {
  user_id: string;
  drawing_url: string | null;
  hidden: boolean;
}

const png = () => {
  const form = new FormData();
  form.set("file", new File([drawing() as BlobPart], "a.png", { type: "image/png" }));
  return { form, expect: 204 };
};
const befriend = async (w: World, a: string, b: string) => {
  await w.call(a, "PUT", `/friends/${b}`);
  eq((await w.call(b, "PUT", `/friends/${a}`)).relation, "FRIENDS");
};
const block = (w: World, me: string, other: string) =>
  w.call(me, "PUT", `/blocks/${other}`, { expect: 204 });
const say = async (w: World, user: string, path: string, text: string) => {
  const id = crypto.randomUUID();
  await w.call(user, "PUT", `${path}/comments/${id}`, { json: { text }, expect: 204 });
  return id;
};
const bodies = async (w: World, user: string, path: string) =>
  (await w.call(user, "GET", `${path}/comments`)).map((c: { body: string }) => c.body).sort();
const story = async (w: World, user: string) => {
  const id = crypto.randomUUID();
  await w.call(user, "PUT", `/stories/${id}`, png());
  return id;
};

/** 셋이 끝낸 릴레이. */
async function finished(w: World) {
  const { group, users } = await w.group(3);
  await w.tick(21);
  const order = await w.order(group, users[0]);
  for (const u of order) await w.play(group, u, { answer: "모름" });
  const [{ round_id }] = await w.call(order[0], "GET", `/groups/${group}/rounds`);
  return { group, order, round: `/rounds/${round_id}` };
}

/** 셋이 그림을 내고 투표 중인 그림 대결. */
async function battle(w: World) {
  const { group, users } = await w.group(3);
  await addGamePrompts(sql, "BATTLE");
  await w.call(users[0], "PUT", `/groups/${group}/games`, {
    json: { games: ["BATTLE"], ai_judge: false },
  });
  w.now = new Date("2026-12-29T09:00:00+09:00");
  await w.runGames();
  const { games } = await w.call(users[0], "GET", `/groups/${group}/games`);
  const game = `/games/${games[0].session.session_id}`;
  for (const u of users) {
    await w.call(u, "POST", `${game}/start`);
    await w.call(u, "POST", `${game}/drawing`, { form: png().form });
  }
  return { users, game };
}

scenario("차단하면 친구가 끊기고 상대는 나를 찾을 수 없다", async (w) => {
  const [a, b] = [await w.user("가"), await w.user("나")];
  await befriend(w, a, b);
  const shown = await story(w, a);
  const { code } = await w.call(a, "GET", "/friends");
  await w.call(b, "PUT", `/people/${a}/portraits/${crypto.randomUUID()}`, png());
  await block(w, a, b);
  await block(w, a, b);
  eq((await w.call(a, "GET", "/blocks")).map((p: { user_id: string }) => p.user_id), [b]);
  eq(await w.call(b, "GET", "/blocks"), []);
  eq((await w.call(a, "GET", "/friends")).friends, []);
  eq((await w.call(a, "GET", `/people/${b}`)).relation, "BLOCKED");
  eq((await w.call(a, "GET", "/me/portraits")).posts, []); // 차단한 사람이 그려 준 나
  eq((await w.call(a, "GET", `/people/${a}`)).mine.portraits, 0);

  await w.fails(404, b, "GET", `/people/${a}`);
  await w.fails(404, b, "GET", `/posts/${shown}`);
  await w.fails(404, b, "PUT", `/friends/${a}`);
  eq(await w.fails(404, b, "POST", "/friends", { json: { code } }), "INVALID_FRIEND_CODE");
  eq(await w.fails(409, a, "PUT", `/friends/${b}`), "BLOCKED");

  await w.call(b, "DELETE", `/blocks/${a}`, { expect: 204 }); // 남의 차단은 풀 수 없다
  await w.fails(404, b, "GET", `/people/${a}`);
  await w.call(a, "DELETE", `/blocks/${b}`, { expect: 204 });
  eq((await w.call(a, "GET", "/me/portraits")).posts.length, 1);
  eq((await w.call(b, "GET", `/people/${a}`)).relation, "NONE");
  await befriend(w, a, b);

  await w.fails(422, a, "PUT", `/blocks/${a}`);
  await w.fails(404, a, "PUT", `/blocks/${crypto.randomUUID()}`);
});

scenario("요청과 차단이 겹쳐도 차단한 사람과 친구가 되지 않는다", async (w) => {
  for (let i = 0; i < 5; i++) {
    const [a, b] = [await w.user("가"), await w.user("나")];
    await w.call(a, "PUT", `/friends/${b}`);
    await Promise.all([w.request(b, "PUT", `/friends/${a}`), block(w, a, b)]);
    eq((await sql`select 1 from friendships where ${a} in (user_a, user_b)`).length, 0);
  }
});

scenario("차단한 사이에는 함께 아는 친구의 그림에서도 댓글이 보이지 않는다", async (w) => {
  const [a, b, c] = [await w.user("가"), await w.user("나"), await w.user("다")];
  await befriend(w, a, c);
  await befriend(w, b, c);
  const path = `/posts/${await story(w, c)}`;
  await say(w, a, path, "가의 말");
  await say(w, b, path, "나의 말");
  await block(w, a, b);
  eq(await bodies(w, a, path), ["가의 말"]);
  eq(await bodies(w, b, path), ["나의 말"]);
  eq(await bodies(w, c, path), ["가의 말", "나의 말"]);
  eq((await w.call(a, "GET", path)).comment_count, 1);
});

scenario("그룹에서는 릴레이가 이어지고, 차단한 사람의 결과와 찌르기만 가린다", async (w) => {
  const { group, order: [a, b, c], round } = await finished(w);
  await say(w, b, round, "나의 말");
  await block(w, a, b);
  const steps = async (u: string) => (await w.call(u, "GET", `${round}/result`)).steps;
  const [mine, hidden] = await steps(a);
  assert(mine.drawing_url);
  eq([hidden.drawing_url, hidden.text], [null, "가린 내용이에요"]);
  for (const u of [b, c]) assert((await steps(u)).slice(0, 2).every((s: Shown) => s.drawing_url));
  eq(await bodies(w, a, round), []);
  eq((await w.call(a, "GET", `/groups/${group}/rounds`))[0].comment_count, 0);

  await w.tick(24);
  const [first] = await w.order(group, a);
  const other = first === a ? b : a;
  await block(w, first, other);
  w.now = new Date(w.now.getTime() + 3 * 3_600_000);
  await w.call(other, "POST", `/groups/${group}/nudge`);
  eq((await w.pushes("NUDGE")).length, 0);
  await w.play(group, first); // 차단해도 차례는 그대로 이어진다
});

scenario("끝난 게임에서 차단한 사람의 그림을 가린다", async (w) => {
  const { users: [a, b, c], game } = await battle(w);
  await block(w, a, b);
  await w.runGames(24 * 60);
  const hidden = async (u: string) =>
    (await w.call(u, "GET", game)).result.entries
      .filter((e: Shown) => e.hidden && !e.drawing_url).map((e: Shown) => e.user_id);
  eq([await hidden(a), await hidden(b), await hidden(c)], [[b], [], []]);
});

scenario("계정을 지우면 차단 기록도 지운다", async (w) => {
  const [a, b, c] = [await w.user("가"), await w.user("나"), await w.user("다")];
  await block(w, a, b);
  await block(w, c, a);
  await w.call(a, "POST", "/me/delete", { json: {} });
  eq((await sql`select 1 from blocks`).length, 0);
});
