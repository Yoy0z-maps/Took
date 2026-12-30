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

const report = (w: World, me: string, kind: string, target_id: string, o: object = {}) =>
  w.call(me, "POST", "/reports", { json: { kind, target_id, reason: "ABUSE", ...o }, expect: 204 });
const announce = async (w: World) =>
  (await (await w.internal("/announce-reports")).json()).announced as boolean;
/** 디스코드로 받은 링크로 신고 페이지가 하는 요청. */
async function desk(w: World) {
  await announce(w);
  const token = w.discord.at(-1).content.match(/reports\/#([\w.-]+)/)[1];
  const call = async (method: string, path = "", json?: object, expect = 200) => {
    const r = await w.app.request(`http://test/api/review/reports${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: json && JSON.stringify(json),
    });
    eq(r.status, expect);
    return r;
  };
  const list = async () => (await (await call("GET")).json()).reports;
  const settle = async (remove: boolean, expect = 204) =>
    await call("POST", `/${(await list())[0].id}`, { remove }, expect);
  return { call, list, settle };
}

scenario("신고한 그림은 나에게 바로 가려지고, 운영자가 지우면 모두에게서 사라진다", async (w) => {
  const [a, b, c] = [await w.user("가"), await w.user("나"), await w.user("다")];
  await befriend(w, a, b);
  await befriend(w, a, c);
  const post = await story(w, a);
  await w.fails(404, await w.user("라"), "POST", "/reports", {
    json: { kind: "POST", target_id: post, reason: "SPAM" },
  });
  await w.fails(422, a, "POST", "/reports", {
    json: { kind: "POST", target_id: post, reason: "SPAM" },
  });
  for (const bad of [{ reason: "toString" }, { kind: "X" }, { note: "가".repeat(201) }]) {
    await w.fails(422, b, "POST", "/reports", {
      json: { kind: "POST", target_id: post, reason: "SPAM", ...bad },
    });
  }
  await report(w, b, "POST", post, { reason: "SEXUAL", note: "불편해요" });
  await w.fails(404, b, "GET", `/posts/${post}`);
  await w.call(c, "GET", `/posts/${post}`);
  w.now = new Date(w.now.getTime() + 60_000);
  await report(w, c, "POST", post, { reason: "SPAM" });

  const { call, list, settle } = await desk(w);
  assert(!JSON.stringify(w.discord).includes("불편해요"));
  eq(await announce(w), false);
  const [item, ...rest] = await list();
  eq(rest, []);
  eq([item.nickname, item.reasons, item.notes, item.has_image], [
    "가",
    ["성적인 내용", "스팸이나 광고"],
    ["불편해요"],
    true,
  ]);
  eq((await call("GET", `/${item.id}/image`)).headers.get("content-type"), "image/png");
  await settle(true);
  await call("POST", `/${item.id}`, { remove: true }, 204); // 두 번 눌러도 된다
  await w.fails(404, a, "GET", `/posts/${post}`);
  eq(w.files.size, 0);
  eq(await list(), []);
  eq((await sql`select 1 from reports where note <> '' or outcome <> 'REMOVED'`).length, 0);
  const token = await w.device(a);
  w.sent = [];
  await w.deliver();
  eq(
    w.sent.filter((p) => p.to === token).at(-1)!.body,
    "신고받은 내용을 확인하고 지웠어요. 이유: 성적인 내용",
  );
});

scenario("신고받은 스토리에 붙인 글자와 GIF도 운영자에게 보인다", async (w) => {
  const [a, b] = [await w.user("가"), await w.user("나")];
  await befriend(w, a, b);
  const post = await story(w, a);
  const place = { x: 0.5, y: 0.5, size: 0.2, angle: 0 };
  const url = "https://static.klipy.com/ii/x.gif";
  const decorations = [
    { kind: "TEXT", ...place, text: "나쁜 말", color: "#000000", fill: false },
    { kind: "GIF", ...place, id: "x", url, ratio: 1 },
  ];
  await w.call(a, "PUT", `/posts/${post}/decorations`, { json: { decorations }, expect: 204 });
  await report(w, b, "POST", post);
  const [item] = await (await desk(w)).list();
  eq([item.text, item.has_image], [`나쁜 말\n${url}`, true]);
});

scenario("문제가 없으면 그대로 두고 신고한 사람에게만 계속 가린다", async (w) => {
  const [a, b] = [await w.user("가"), await w.user("나")];
  await befriend(w, a, b);
  const path = `/posts/${await story(w, a)}`;
  const comment = await say(w, b, path, "안녕");
  await report(w, a, "POST_COMMENT", comment);
  const { settle, list } = await desk(w);
  eq((await list())[0].text, "안녕");
  await settle(false);
  eq([await bodies(w, a, path), await bodies(w, b, path)], [[], ["안녕"]]);
  eq((await w.pushes("REMOVED")).length, 0);
});

scenario("릴레이의 그림, 글, 댓글을 신고하고 지운다", async (w) => {
  const { order: [a, b, c], round } = await finished(w);
  const steps = async (u: string) => (await w.call(u, "GET", `${round}/result`)).steps;
  const [first, , guess] = await steps(b);
  eq((await steps(b)).map((s: { reportable: boolean }) => s.reportable), [true, false, true]);
  const comment = await say(w, a, round, "나쁜 말");
  await report(w, b, "TURN", first.turn_id);
  await report(w, b, "TURN", guess.turn_id);
  await report(w, b, "COMMENT", comment);
  eq((await steps(b)).map((s: { text: string }) => s.text), [
    "가린 내용이에요",
    null,
    "가린 내용이에요",
  ]);
  eq(await bodies(w, b, round), []);
  assert((await steps(c))[0].drawing_url);
  const { settle } = await desk(w);
  for (let i = 0; i < 3; i++) await settle(true);
  eq((await steps(c)).map((s: { text: string }) => s.text), [
    "지운 그림이에요",
    null,
    "지운 글이에요",
  ]);
  eq(await bodies(w, c, round), []);
  eq((await w.call(a, "GET", `/people/${a}/posts`)).posts, []);
});

scenario("이어 그리는 중에도 앞 그림을 신고할 수 있고, 끝난 뒤에 지운다", async (w) => {
  const { group, users } = await w.group(3);
  await w.tick(21);
  const order = await w.order(group, users[0]);
  await w.play(group, order[0]);
  const { turn_id } = (await w.current(group, order[1])).my_turn;
  const { drawing_id } = await w.call(order[1], "GET", `/turns/${turn_id}/input`);
  const body = { json: { kind: "TURN", target_id: drawing_id, reason: "SEXUAL" } };
  await w.fails(404, order[2], "POST", "/reports", body);
  await report(w, order[1], "TURN", drawing_id);
  const { settle, list } = await desk(w);
  eq((await list())[0].open, true);
  await settle(true, 409);
  await w.play(group, order[1]);
  await w.play(group, order[2]);
  await settle(true);
  eq(await list(), []);
});

scenario("투표 중에 신고해도 누가 그렸는지 알 수 없고, 예전 앱의 신고도 받는다", async (w) => {
  const { users: [a, b, c], game } = await battle(w);
  const ballot = async (u: string) => (await w.call(u, "GET", game)).ballot.candidates;
  const [target] = (await ballot(a)).filter((d: { mine: boolean }) => !d.mine);
  await w.call(a, "POST", `${game}/feedback`, {
    json: { kind: "REPORT", value: target.id },
    expect: 204,
  });
  eq((await w.call(a, "GET", game)).feedback, [{ kind: "REPORT", value: target.id }]);
  const { settle } = await desk(w);
  await settle(true, 409);
  await w.runGames(24 * 60);
  const shown = async (u: string) =>
    (await w.call(u, "GET", game)).result.entries.filter((e: Shown) => e.drawing_url).length;
  eq([await shown(a), await shown(b), await shown(c)], [2, 3, 3]);
  await settle(true);
  eq([await shown(a), await shown(b), await shown(c)], [2, 2, 2]);
});

scenario("신고받은 프로필을 지우면 사진과 닉네임이 사라진다", async (w) => {
  const [a, b] = [await w.user("나쁜 이름"), await w.user("나")];
  await w.call(a, "PUT", "/me/avatar", { form: png().form });
  await report(w, b, "PERSON", a);
  const { settle, list } = await desk(w);
  eq([(await list())[0].text, (await list())[0].has_image], ["나쁜 이름", true]);
  await settle(true);
  const { nickname, avatar_id } = await w.call(a, "GET", "/me");
  assert(/^Took-\d{4}$/.test(nickname));
  eq([avatar_id, w.files.size], [null, 0]);
});

scenario("신고 알림은 실패하면 다시 보내고, 처리할 때까지 하루에 한 번 알린다", async (w) => {
  const [a, b] = [await w.user("가"), await w.user("나")];
  eq(await announce(w), false);
  await report(w, b, "PERSON", a);
  eq(await announce(w), true);
  w.now = new Date(w.now.getTime() + 23 * 3_600_000);
  eq(await announce(w), false);
  w.now = new Date(w.now.getTime() + 3_600_000);
  eq(await announce(w), true);
  eq(w.discord.length, 2);
  await w.call(a, "POST", "/me/delete", { json: {} }); // 지운 사람에 대한 신고도 지운다
  eq((await sql`select 1 from reports`).length, 0);

  const url = "http://test/api/review/reports";
  eq((await w.app.request(url)).status, 401);
});
