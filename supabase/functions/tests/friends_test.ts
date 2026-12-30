import { assert, assertEquals as eq } from "@std/assert";
import { addGamePrompts, drawing, prepareDatabase, PROMPTS, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });

const png = () => {
  const form = new FormData();
  form.set("file", new File([drawing() as BlobPart], "a.png", { type: "image/png" }));
  return { form, expect: 204 };
};
const befriend = async (w: World, a: string, b: string) => {
  await w.call(a, "PUT", `/friends/${b}`);
  eq((await w.call(b, "PUT", `/friends/${a}`)).relation, "FRIENDS");
};
const pageOf = (w: World, viewer: string, owner: string) =>
  w.call(viewer, "GET", `/people/${owner}/posts`);
const story = async (w: World, user: string) => {
  const id = crypto.randomUUID();
  await w.call(user, "PUT", `/stories/${id}`, png());
  return id;
};
const hours = (w: World, n: number) => w.now = new Date(w.now.getTime() + n * 3_600_000);

/** 셋이 끝낸 릴레이. 앞의 두 사람이 그렸고, 첫 사람은 그룹 밖의 친구가 있다. */
async function finished(w: World) {
  const { group, users } = await w.group(3);
  await w.tick(21);
  const order = await w.order(group, users[0]);
  for (const u of order) await w.play(group, u, { answer: "모름" });
  const friend = await w.user("바깥친구");
  await befriend(w, order[0], friend);
  const [post] = (await pageOf(w, order[0], order[0])).posts;
  return { group, order, friend, post };
}

scenario("요청을 받아 줘야 서로 친구가 되고, 끊으면 둘 다 끊긴다", async (w) => {
  const [a, b, c] = [await w.user("가"), await w.user("나"), await w.user("다")];
  const token = await w.device(b);
  const { code } = await w.call(b, "GET", "/friends");
  eq((await w.call(b, "GET", "/friends")).code, code);
  eq(await w.call(a, "POST", "/friends", { json: { code: ` ${code.toLowerCase()} ` } }), {
    user_id: b,
    relation: "SENT",
  });
  eq((await w.call(a, "PUT", `/friends/${b}`)).relation, "SENT"); // 혼자서는 친구가 될 수 없다
  eq((await w.call(b, "GET", "/friends")).received.map((p: { user_id: string }) => p.user_id), [a]);
  eq((await w.call(b, "GET", `/people/${b}`)).mine.requests, 1);
  await w.deliver();
  eq(w.sent, [{
    to: token,
    title: "Took!",
    body: "가님이 친구가 되고 싶대!",
    data: { url: `took://people/${a}` },
  }]);
  eq((await w.call(b, "PUT", `/friends/${a}`)).relation, "FRIENDS");
  for (const u of [a, b]) {
    eq((await w.call(u, "GET", "/friends")).friends.length, 1);
    eq((await w.call(c, "GET", `/people/${u}`)).friend_count, 1);
  }
  await w.call(a, "DELETE", `/friends/${b}`, { expect: 204 });
  eq((await w.call(b, "GET", `/people/${a}`)).relation, "NONE");
  await w.call(a, "PUT", `/friends/${b}`); // 같은 날 다시 보내도 알림이 겹쳐 실패하지 않는다
  eq((await w.pushes("FRIEND_REQUEST")).length, 1);

  eq(await w.fails(409, b, "POST", "/friends", { json: { code } }), "CANNOT_BEFRIEND_SELF");
  eq(
    await w.fails(404, a, "POST", "/friends", { json: { code: "ZZZZZZZZ" } }),
    "INVALID_FRIEND_CODE",
  );
  await w.fails(404, a, "PUT", `/friends/${crypto.randomUUID()}`);
});

scenario("동시에 서로 요청해도 친구가 된다", async (w) => {
  const [a, b] = [await w.user("가"), await w.user("나")];
  await Promise.all([w.call(a, "PUT", `/friends/${b}`), w.call(b, "PUT", `/friends/${a}`)]);
  eq((await w.call(a, "GET", `/people/${b}`)).relation, "FRIENDS");
});

scenario("릴레이가 끝나면 그린 사람의 페이지에 올라가고 친구만 본다", async (w) => {
  const { group, users } = await w.group(3);
  await w.tick(21);
  const order = await w.order(group, users[0]);
  await w.play(group, order[0]);
  eq((await pageOf(w, order[0], order[0])).posts, []); // 끝나기 전에는 올리지 않는다
  await w.play(group, order[1]);
  await w.play(group, order[2]);
  const [mine] = (await pageOf(w, order[0], order[0])).posts;
  eq([mine.kind, mine.prompt, mine.mine, mine.shared], ["RELAY", PROMPTS[0], true, true]);
  eq((await pageOf(w, order[2], order[2])).posts, []); // 글로 맞힌 사람

  // 같은 그룹이어도 친구가 아니면 볼 수 없다.
  eq((await pageOf(w, order[1], order[0])).posts, []);
  for (const path of ["", "/image", "/comments"]) {
    await w.fails(404, order[1], "GET", `/posts/${mine.id}${path}`);
  }
  await befriend(w, order[0], order[1]);
  eq((await pageOf(w, order[1], order[0])).posts.length, 1);
  assert((await w.call(order[1], "GET", `/posts/${mine.id}/image`)).length > 0);
});

scenario("친구의 그룹이 아직 하지 않은 제시어는 이름을 가린다", async (w) => {
  const { group, order, friend, post } = await finished(w);
  const seen = async () => (await w.call(friend, "GET", `/posts/${post.id}`)).prompt;
  eq(await seen(), PROMPTS[0]);
  const { id: behind } = await w.call(friend, "POST", "/groups", {
    expect: 201,
    json: { name: "늦은 그룹" },
  });
  await sql`update groups set next_prompt_seq = 1 where id = ${behind}`;
  eq(await seen(), null);
  eq((await w.call(order[0], "GET", `/posts/${post.id}`)).prompt, PROMPTS[0]);
  await sql`update groups set next_prompt_seq = 2 where id = ${behind}`;
  eq(await seen(), PROMPTS[0]);
  assert(group);
});

scenario("그림은 메인에 저절로 나오고 그림이나 그룹마다 가릴 수 있다", async (w) => {
  const { group, order, friend, post } = await finished(w);
  const feed = async (u: string) =>
    (await w.call(u, "GET", "/feed")).posts.map((p: { id: string }) => p.id);
  eq([await feed(friend), await feed(order[0])], [[post.id], [post.id]]);
  assert(!(await feed(order[1])).includes(post.id)); // 친구가 아니면 보이지 않는다
  const share = (on: boolean) =>
    w.call(order[0], "PUT", `/posts/${post.id}/share`, { json: { on } });
  await w.fails(404, friend, "PUT", `/posts/${post.id}/share`, { json: { on: false } });
  eq((await share(false)).shared, false);
  eq([await feed(friend), await feed(order[0])], [[], []]);
  eq((await pageOf(w, friend, order[0])).posts.length, 1); // 마이 페이지에는 남는다
  await share(true);

  const home = (u: string, on: unknown) =>
    w.call(u, "PUT", `/groups/${group}/home`, { json: { on } });
  await home(order[1], false); // 남의 설정은 내 그림에 영향을 주지 않는다
  eq(await feed(friend), [post.id]);
  eq((await home(order[0], false)).on_home, false);
  eq([await feed(friend), await feed(order[0])], [[], []]);
  eq((await w.call(order[0], "GET", `/posts/${post.id}`)).group_hidden, true);
  eq((await w.call(friend, "GET", `/posts/${post.id}`)).group_hidden, false);
  await w.fails(404, friend, "PUT", `/groups/${group}/home`, { json: { on: false } });
  await w.fails(422, order[0], "PUT", `/groups/${group}/home`, { json: { on: "false" } });
  await home(order[0], true);
  eq(await feed(friend), [post.id]);
  await w.call(friend, "DELETE", `/friends/${order[0]}`, { expect: 204 });
  eq(await feed(friend), []);
});

scenario("그림의 좋아요와 댓글은 그룹의 댓글과 따로다", async (w) => {
  const { group, order: [owner], friend, post } = await finished(w);
  const path = `/posts/${post.id}`;
  await w.call(friend, "PUT", `${path}/like`);
  const liked = await w.call(friend, "PUT", `${path}/like`);
  eq([liked.likes, liked.liked], [1, true]);
  eq((await w.call(owner, "GET", path)).liked, false);
  eq((await w.call(friend, "DELETE", `${path}/like`)).likes, 0);

  const [one, two] = [crypto.randomUUID(), crypto.randomUUID()];
  const say = (u: string, id: string, text: string, expect = 204) =>
    w.call(u, "PUT", `${path}/comments/${id}`, { json: { text }, expect });
  await say(friend, one, " 잘  그렸다 ");
  await say(friend, one, "잘 그렸다");
  await say(owner, two, "고마워");
  await say(owner, crypto.randomUUID(), " ", 422);
  const bodies = async () =>
    (await w.call(owner, "GET", `${path}/comments`)).map((c: { body: string }) => c.body);
  eq((await bodies()).sort(), ["고마워", "잘 그렸다"]);
  eq((await w.call(owner, "GET", `/groups/${group}/rounds`))[0].comment_count, 0);
  await w.fails(404, friend, "DELETE", `/post-comments/${two}`);
  await w.call(owner, "DELETE", `/post-comments/${one}`, { expect: 204 }); // 내 그림에 달린 남의 댓글
  eq(await bodies(), ["고마워"]);
});

scenario("게시물만 지우면 그룹에는 남고, 그룹에서도 지우면 파일까지 사라진다", async (w) => {
  const { group, order, friend, post } = await finished(w);
  const [{ round_id }] = await w.call(order[1], "GET", `/groups/${group}/rounds`);
  const step = async (n: number) =>
    (await w.call(order[1], "GET", `/rounds/${round_id}/result`)).steps[n];
  const files = w.files.size;
  await w.fails(404, friend, "DELETE", `/posts/${post.id}`);
  await w.call(friend, "PUT", `/posts/${post.id}/like`);
  await w.call(order[0], "DELETE", `/posts/${post.id}`, { expect: 204 });
  eq((await pageOf(w, order[0], order[0])).posts, []);
  assert((await step(0)).drawing_url);
  eq(w.files.size, files);

  const [other] = (await pageOf(w, order[1], order[1])).posts;
  await w.call(order[1], "DELETE", `/posts/${other.id}?everywhere=1`, { expect: 204 });
  eq([(await step(1)).drawing_url, (await step(1)).text], [null, "지운 그림이에요"]);
  eq(w.files.size, files - 2);
});

scenario("게임에서 그린 그림도 끝나면 올라가고 그룹에서 지울 수 있다", async (w) => {
  const { group, users } = await w.group(3);
  await addGamePrompts(sql, "BATTLE");
  await w.call(users[0], "PUT", `/groups/${group}/games`, {
    json: { games: ["BATTLE"], ai_judge: false },
  });
  w.now = new Date("2026-12-29T09:00:00+09:00");
  await w.runGames();
  const { games } = await w.call(users[0], "GET", `/groups/${group}/games`);
  const game = games[0].session.session_id;
  for (const u of users) {
    await w.call(u, "POST", `/games/${game}/start`);
    await w.call(u, "POST", `/games/${game}/drawing`, { form: png().form });
  }
  eq((await pageOf(w, users[0], users[0])).posts, []); // 투표 중
  await w.runGames(24 * 60);
  const [post] = (await pageOf(w, users[0], users[0])).posts;
  eq([post.kind, post.mode], ["GAME", "BATTLE"]);
  await w.call(users[0], "DELETE", `/posts/${post.id}?everywhere=1`, { expect: 204 });
  const { entries } = (await w.call(users[1], "GET", `/games/${game}`)).result;
  eq(entries.filter((e: { drawing_url: string }) => !e.drawing_url).length, 1);
});

scenario("스토리는 24시간 보이고, 하이라이트로 남기면 페이지에 남는다", async (w) => {
  const [a, b, c] = [await w.user("가"), await w.user("나"), await w.user("다")];
  await befriend(w, a, b);
  await befriend(w, b, c);
  const [gone, kept] = [await story(w, a), await story(w, a)];
  await w.call(a, "PUT", `/stories/${kept}`, png()); // 다시 보내도 하나
  eq(w.files.size, 2);
  await story(w, b);
  const tray = async (u: string) => await w.call(u, "GET", "/stories");
  eq((await tray(b)).map((t: { user: { user_id: string } }) => t.user.user_id), [b, a]);
  eq((await tray(c)).length, 1); // 친구의 친구 것은 보이지 않는다
  await w.fails(404, c, "GET", `/posts/${kept}/image`);

  await w.call(b, "PUT", `/posts/${kept}/seen`, { expect: 204 });
  eq((await tray(b))[1].seen, false);
  await w.call(b, "PUT", `/posts/${gone}/seen`, { expect: 204 });
  eq((await tray(b))[1].seen, true);
  eq((await w.call(a, "GET", `/posts/${kept}`)).views, 1);
  eq((await w.call(b, "GET", `/posts/${kept}`)).views, null);
  const comment = `/posts/${kept}/comments/${crypto.randomUUID()}`;
  await w.call(b, "PUT", comment, { json: { text: "하하" }, expect: 204 });
  await w.fails(422, a, "PUT", `/posts/${kept}/share`, { json: { on: true } });

  await w.fails(404, b, "PUT", `/posts/${kept}/highlight`, { json: { on: true } });
  await w.call(a, "PUT", `/posts/${kept}/highlight`, { json: { on: true }, expect: 204 });
  hours(w, 24);
  eq(await tray(b), []);
  await w.fails(404, a, "GET", `/posts/${gone}`);
  eq((await w.call(b, "GET", `/people/${a}`)).highlights.map((s: { id: string }) => s.id), [kept]);
  eq((await w.call(c, "GET", `/people/${a}`)).highlights, []);
  eq((await w.call(b, "GET", `/posts/${kept}/comments`)).length, 1);
  const clear = async () => (await (await w.internal("/clear-stories")).json()).cleared;
  eq(await clear(), 0); // 해가 바뀌기 전에는 서버에 남는다
  w.now = new Date("2027-01-01T00:00:00+09:00");
  eq(await clear(), 2); // a의 것 하나와 b의 것
  eq(w.files.size, 1);
  await w.call(a, "PUT", `/posts/${kept}/highlight`, { json: { on: false }, expect: 204 });
  eq((await w.call(b, "GET", `/people/${a}`)).highlights, []);
  eq(await clear(), 1); // 지난해의 하이라이트를 내리면 지운다
  eq(w.files.size, 0);
});

scenario("12월 31일에 올린 스토리는 새해에도 24시간을 채운 뒤에 지운다", async (w) => {
  const a = await w.user("가");
  w.now = new Date("2026-12-31T23:00:00+09:00");
  const late = await story(w, a);
  w.now = new Date("2027-01-01T00:30:00+09:00");
  await story(w, a);
  const clear = async () => (await (await w.internal("/clear-stories")).json()).cleared;
  eq(await clear(), 0);
  await w.call(a, "GET", `/posts/${late}`);
  w.now = new Date("2027-01-03T00:00:00+09:00");
  eq(await clear(), 1); // 새해에 올린 것은 다음 해까지 남는다
  eq(await clear(), 0);
});

scenario("스토리에 붙인 글자와 GIF는 올릴 때도 나중에도 바꿀 수 있다", async (w) => {
  const [a, b] = [await w.user("가"), await w.user("나")];
  await befriend(w, a, b);
  const place = { x: 0.5, y: 0.25, size: 0.1, angle: -12.5 };
  const text = { kind: "TEXT", ...place, text: "안녕 🎉", color: "#E4572E", fill: true };
  const url = "https://static.klipy.com/ii/ab/1/2/x.gif?k=1";
  const gif = { kind: "GIF", ...place, id: "hello-1", url, ratio: 1.5 };
  const id = crypto.randomUUID();
  const upload = (decorations: string) => {
    const { form } = png();
    form.set("decorations", decorations);
    return { form };
  };
  await w.fails(422, a, "PUT", `/stories/${id}`, upload("아님"));
  eq(w.files.size, 0);
  await w.call(a, "PUT", `/stories/${id}`, {
    ...upload(JSON.stringify([{ ...text, extra: 1 }, gif])),
    expect: 204,
  });
  const seen = async (u: string) => (await w.call(u, "GET", `/posts/${id}`)).decorations;
  eq(await seen(b), [text, gif]); // 모르는 값은 버린다

  const path = `/posts/${id}/decorations`;
  const send = (decorations: unknown) => ({ json: { decorations } });
  await w.fails(404, b, "PUT", path, send([]));
  for (
    const wrong of [
      "글자",
      [null],
      [{ ...text, kind: "VIDEO" }],
      [{ ...text, text: " " }],
      [{ ...text, text: "가".repeat(61) }],
      [{ ...text, color: "red" }],
      [{ ...text, x: 1.2 }],
      [{ ...text, size: "0.1" }],
      [{ ...gif, url: "https://example.com/x.gif" }],
      [{ ...gif, url: "http://static.klipy.com/x.gif" }],
      [{ ...gif, url: "https://static.klipy.com@example.com/x.gif" }],
      Array(6).fill(gif),
      Array(21).fill(text),
    ]
  ) await w.fails(422, a, "PUT", path, send(wrong));
  eq(await seen(b), [text, gif]);

  await w.call(a, "PUT", `/posts/${id}/highlight`, { json: { on: true }, expect: 204 });
  hours(w, 24);
  await w.call(a, "PUT", path, { ...send([text]), expect: 204 });
  eq((await w.call(b, "GET", `/people/${a}`)).highlights[0].decorations, [text]);
  await w.call(a, "PUT", path, { ...send([]), expect: 204 });
  eq(await seen(b), []);

  const portrait = crypto.randomUUID();
  await w.call(b, "PUT", `/people/${a}/portraits/${portrait}`, png());
  await w.fails(422, a, "PUT", `/posts/${portrait}/decorations`, send([text]));
});

scenario("친구가 그려 준 나는 나만 본다", async (w) => {
  const [a, b, c] = [await w.user("가"), await w.user("나"), await w.user("다")];
  await befriend(w, a, b);
  await befriend(w, b, c);
  const id = crypto.randomUUID();
  await w.fails(404, c, "PUT", `/people/${a}/portraits/${id}`, { form: png().form });
  await w.call(a, "PUT", `/people/${b}/portraits/${id}`, png());
  await w.call(a, "PUT", `/people/${b}/portraits/${id}`, png());
  const { posts } = await w.call(b, "GET", "/me/portraits");
  eq(posts.map((p: { drawn_by: unknown }) => p.drawn_by), [{ user_id: a, nickname: "가" }]);
  eq((await w.call(b, "GET", `/people/${b}`)).mine.portraits, 1);
  eq((await w.pushes("PORTRAIT")).length, 1);
  for (const u of [a, c]) {
    await w.fails(404, u, "GET", `/posts/${id}`);
    await w.fails(404, u, "GET", `/posts/${id}/image`);
    eq((await pageOf(w, u, b)).posts, []);
    eq((await w.call(u, "GET", `/people/${b}`)).mine, null);
  }
  await w.fails(404, a, "DELETE", `/posts/${id}`);
  await w.call(b, "DELETE", `/posts/${id}`, { expect: 204 });
  eq(w.files.size, 0);
});

scenario("계정을 지우면 친구, 그림, 스토리, 그려 준 그림, 댓글이 모두 지워진다", async (w) => {
  const { order: [a, b], friend, post } = await finished(w);
  await befriend(w, a, b);
  await story(w, a);
  await w.call(a, "PUT", `/people/${friend}/portraits/${crypto.randomUUID()}`, png());
  await w.call(friend, "PUT", `/people/${a}/portraits/${crypto.randomUUID()}`, png());
  const [other] = (await pageOf(w, a, b)).posts;
  await w.call(a, "PUT", `/posts/${other.id}/like`);
  const comment = `/posts/${other.id}/comments/${crypto.randomUUID()}`;
  await w.call(a, "PUT", comment, { json: { text: "안녕" }, expect: 204 });
  await w.call(friend, "PUT", `/posts/${post.id}/like`);

  await w.call(a, "POST", "/me/delete", { json: {} });
  await w.fails(404, friend, "GET", `/people/${a}`);
  await w.fails(404, friend, "GET", `/posts/${post.id}`);
  eq((await w.call(friend, "GET", "/friends")).friends, []);
  eq((await w.call(friend, "GET", "/me/portraits")).posts, []);
  const left = await w.call(b, "GET", `/posts/${other.id}`);
  eq([left.likes, left.comment_count], [0, 0]);
  eq((await sql`select 1 from posts where ${a} in (user_id, drawn_by)`).length, 0);
  eq((await sql`select 1 from notification_outbox where payload->>'sender_id' = ${a}`).length, 0);
  eq(w.files.size, 2); // b의 릴레이 그림과 흐린 그림
});

scenario("더 볼 것이 있으면 알려 준다", async (w) => {
  const a = await w.user("가");
  const b = await w.user("나");
  await befriend(w, a, b);
  for (let i = 0; i < 3; i++) {
    await w.call(b, "PUT", `/people/${a}/portraits/${crypto.randomUUID()}`, png());
  }
  const get = (limit: number | string) => w.call(a, "GET", `/me/portraits?limit=${limit}`);
  eq([(await get(2)).posts.length, (await get(2)).more], [2, true]);
  eq([(await get(3)).posts.length, (await get(3)).more], [3, false]);
  eq((await get("abc")).posts.length, 3);
});

scenario("공지는 보는 사람의 언어로 보이고, 새로 올라온 것만 센다", async (w) => {
  const a = await w.user("가", "ja");
  await sql`update profiles set created_at = ${w.now}`;
  const add = (ko: string, at: number, en?: string) =>
    sql`insert into notices (title, body, published_at) values (${sql.json({ ko, en: en ?? ko })},
      ${sql.json({ ko })}, ${new Date(w.now.getTime() + at * 3_600_000)})`;
  await add("예전", -1);
  await add("새 소식", 1, "News");
  await add("아직", 5);
  hours(w, 2);
  const unread = async () => (await w.call(a, "GET", `/people/${a}`)).mine.unread_notices;
  eq(await unread(), 1);
  const list = await w.call(a, "GET", "/notices");
  eq(list.map((n: { title: string }) => n.title), ["News", "예전"]);
  eq(list[0].body, "새 소식");
  await w.call(a, "PUT", "/notices/seen", { expect: 204 });
  eq(await unread(), 0);
  hours(w, 4);
  eq(await unread(), 1);
});
