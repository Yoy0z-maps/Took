import { assert, assertEquals as eq, assertThrows } from "@std/assert";
import { decode } from "fast-png";
import {
  drawMsLeft,
  liarCaught,
  MIN_PLAYERS,
  type Mode,
  MODES,
  parseStrokes,
  tallyBattle,
} from "../api/domain/games.ts";
import { rasterize } from "../api/domain/raster.ts";
import { findProblem, type GamePrompt } from "../api/services/gamePrompts.ts";
import { addGamePrompts, drawing, HINT, prepareDatabase, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });

const LINE = { color: "#2B2118", width: 28, points: [100, 100, 500, 500] };

/** 게임을 켜고 다음 날 09:00에 연 그룹. */
async function opened(w: World, mode: Mode, size: number, ai = true) {
  const { group, users, code } = await w.group(size);
  await addGamePrompts(sql, mode);
  for (const u of users) await w.call(u, "PUT", "/me/consent", { json: { terms_version: 1, ai } });
  await w.call(users[0], "PUT", `/groups/${group}/games`, {
    json: { games: [mode], ai_judge: true },
  });
  w.now = new Date("2026-12-29T09:00:00+09:00");
  eq((await w.runGames()).opened, 1);
  const { games } = await w.call(users[0], "GET", `/groups/${group}/games`);
  return { group, users, code, game: games[0].session.session_id as string };
}

const view = (w: World, user: string, game: string) => w.call(user, "GET", `/games/${game}`);

function form(png = drawing()) {
  const data = new FormData();
  data.set("file", new File([png as BlobPart], "d.png", { type: "image/png" }));
  return { form: data };
}
async function draw(w: World, user: string, game: string, size = 200) {
  await w.call(user, "POST", `/games/${game}/start`);
  return await w.call(user, "POST", `/games/${game}/drawing`, form(drawing(false, size)));
}
/** 이 사람의 그림에 투표한다. 작성자는 DB에서만 알 수 있다. */
async function voteFor(w: World, voter: string, game: string, artist: string) {
  const [{ id }] = await sql`
    select s.id from game_submissions s join game_players p on p.id = s.player_id
    where p.session_id = ${game} and p.user_id = ${artist}`;
  return await w.call(voter, "POST", `/games/${game}/vote`, { json: { candidate: id } });
}
const entryOf = (v: { result: { entries: { user_id: string }[] } }, user: string) =>
  // deno-lint-ignore no-explicit-any
  v.result.entries.find((e) => e.user_id === user) as any;

Deno.test("그림 대결 집계: 공동 우승, 툭AI 1표, 사람 표가 없으면 우승 없음", () => {
  const { scores, winners, friendsChoice } = tallyBattle(
    ["a", "b", "c", "d"],
    ["a", "a", "b", "c"],
    "b",
  );
  eq(scores.get("b"), { human: 1, ai: 1, total: 2 });
  eq([winners, friendsChoice], [["a", "b"], ["a"]]);
  const none = tallyBattle(["a", "b"], [], "a");
  eq([none.winners, none.scores.get("a")!.total], [[], 0]);
});

Deno.test("라이어 판정: 단독 최다만 검거, 동률은 라이어 승리, 표가 모자라면 무승부", () => {
  eq(liarCaught(["x", "x", "y", "z"], "x"), true);
  eq(liarCaught(["x", "x", "y", "y"], "x"), false);
  eq(liarCaught(["y", "y", "x"], "x"), false);
  eq(liarCaught(["x", "x"], "x"), null);
});

Deno.test("남은 그리기 시간은 처음 시작한 시각부터 준다", () => {
  const start = new Date(0);
  eq(drawMsLeft("CHALLENGE", start, start), 4000);
  eq(drawMsLeft("CHALLENGE", start, new Date(3000)), 4000);
  eq(drawMsLeft("CHALLENGE", start, new Date(5000)), 2000);
  eq(drawMsLeft("CHALLENGE", start, new Date(9000)), 0);
});

Deno.test("이어 그린 선: 여러 번 떼도 되고, 흰색으로 앞 그림을 지울 수 없다", () => {
  eq(parseStrokes([LINE, LINE, LINE]).length, 3);
  for (
    const bad of [
      null,
      [],
      [{ ...LINE, color: "#FFFFFF" }],
      [{ ...LINE, color: "red" }],
      [{ ...LINE, width: 400 }],
      [{ ...LINE, points: [1] }],
      [{ ...LINE, points: [NaN, 1] }],
      [{ ...LINE, points: [-50, -50, -10, -10] }],
      Array(101).fill(LINE),
    ]
  ) assertThrows(() => parseStrokes(bad));
});

Deno.test("서버에서 그린 그림에 선이 있다", () => {
  const { data, width } = decode(rasterize([LINE], 108));
  const at = (x: number, y: number) => data[(y * width + x) * 3];
  eq([at(30, 30), at(80, 20)], [0x2b, 255]);
});

Deno.test("제시어 검사: 정답이 새는 힌트와 형식 오류를 거른다", () => {
  const good: GamePrompt = {
    category: "가전제품",
    keyword: "냉장고",
    synonyms: ["냉장 고"],
    liar_hint: HINT,
    difficulty: "EASY",
    hint_difficulty: "MEDIUM",
  };
  eq(findProblem("LIAR", good), null);
  assert(findProblem("LIAR", { ...good, liar_hint: "음식을 넣는 냉 장 고 같은 것이다." }));
  assert(findProblem("LIAR", { ...good, liar_hint: null }));
  assert(findProblem("LIAR", { ...good, category: "냉장고류" }));
  assert(findProblem("BATTLE", good));
  assert(findProblem("LIAR", { ...good, keyword: undefined as never }));
});

scenario("그림 대결 완주: 익명 투표, 툭AI의 픽, 결과", async (w) => {
  const { group, users, game } = await opened(w, "BATTLE", 3);
  const [a, b, c] = users;
  const before = await view(w, a, game);
  eq([before.status, before.keyword.startsWith("비밀낱말"), before.me.role], [
    "OPEN",
    true,
    "ARTIST",
  ]);
  await draw(w, a, game, 200);
  await draw(w, b, game, 210);
  // 마감 전에는 남의 그림을 볼 수 없다.
  const [{ id }] = await sql`select s.id from game_submissions s join game_players p
    on p.id = s.player_id where p.user_id = ${a}`;
  await w.fails(404, c, "GET", `/games/${game}/drawings/${id}`);
  await w.call(a, "GET", `/games/${game}/drawings/${id}`);
  eq((await w.runGames()).worked, false);
  eq((await draw(w, c, game, 220)).status, "VOTING"); // 모두 내면 바로 투표

  const ballot = (await view(w, a, game)).ballot;
  eq(ballot.candidates.length, 3);
  eq(ballot.candidates.filter((x: { mine: boolean }) => x.mine).length, 1);
  assert(!JSON.stringify(ballot).includes(b) && !JSON.stringify(ballot).includes("친구"));
  eq((await view(w, a, game)).ballot, ballot); // 순서가 그대로다
  await w.call(a, "GET", ballot.candidates[1].drawing_url.replace("/api/v1", ""));

  eq(
    await w.fails(409, a, "POST", `/games/${game}/vote`, { json: { candidate: id } }),
    "CANNOT_VOTE_SELF",
  );
  await voteFor(w, a, game, b);
  await voteFor(w, a, game, b); // 같은 요청 재시도
  eq((await view(w, a, game)).ballot.voted, 1);
  const other = ballot.candidates.find((x: { id: string; mine: boolean }) =>
    !x.mine && x.id !== id
  );
  const [{ id: cId }] = await sql`select s.id from game_submissions s join game_players p
    on p.id = s.player_id where p.user_id = ${c}`;
  assert(other);
  eq(
    await w.fails(409, a, "POST", `/games/${game}/vote`, { json: { candidate: cId } }),
    "ALREADY_VOTED",
  );
  await voteFor(w, b, game, c);
  // 모두 투표해도 툭AI가 고르는 동안은 끝나지 않는다.
  eq((await voteFor(w, c, game, b)).status, "VOTING");

  let sent: { candidate: string; png: Uint8Array }[] = [];
  w.ai.pick = (_, images) => {
    sent = images;
    return Promise.resolve({
      candidate: images[2].candidate,
      comments: { ko: "표정이 살아 있어!" },
    });
  };
  await w.runGames();
  eq(sent.length, 3);
  eq(new Set(sent.map((s) => decode(s.png).width)).size > 0, true);
  const done = await view(w, a, game);
  eq(done.status, "COMPLETED");
  eq([entryOf(done, b).human, entryOf(done, c).human], [2, 1]);
  eq(done.result.entries.filter((e: { ai_pick: boolean }) => e.ai_pick).length, 1);
  eq(done.result.ai, { state: "DONE", score: null, comment: "표정이 살아 있어!" });
  eq((await w.call(a, "GET", `/groups/${group}/games/history`)).length, 1);
  eq((await w.pushes("GAMES_OPENED")).length, 3);
  eq((await w.pushes("GAME_VOTE")).length, 3);
  eq((await w.pushes("GAME_CLOSED")).length, 3);
  assert(!JSON.stringify(await sql`select payload from notification_outbox`).includes("비밀"));
});

scenario("툭AI가 실패하거나 없는 후보를 골라도 23시에 친구 표로 끝난다", async (w) => {
  const { users, game } = await opened(w, "BATTLE", 3);
  for (const u of users) await draw(w, u, game);
  w.ai.pick = () => Promise.resolve({ candidate: "candidate_9", comments: { ko: "?" } });
  await w.runGames();
  eq((await view(w, users[0], game)).status, "VOTING");
  await voteFor(w, users[0], game, users[1]);
  w.ai.pick = () => Promise.reject(new Error("down"));
  await w.runGames(3);
  w.now = new Date("2026-12-29T23:00:00+09:00");
  // 결과가 나가는 순간 툭AI가 답을 만들고 있던 경우
  await sql`update ai_jobs set next_attempt_at = '2027-01-01'`;
  await w.runGames();
  const done = await view(w, users[0], game);
  eq([done.status, done.result.ai.state], ["COMPLETED", "RESTING"]);
  eq(entryOf(done, users[1]).winner, true);
});

scenario("결과가 나간 뒤 도착한 툭AI의 답은 버린다", async (w) => {
  const { users, game } = await opened(w, "BATTLE", 3);
  for (const u of users) await draw(w, u, game);
  w.ai.pick = async (_, images) => {
    w.ai.pick = () => Promise.reject(new Error("한 번만"));
    w.now = new Date("2026-12-29T23:00:00+09:00");
    await w.runGames();
    return { candidate: images[0].candidate, comments: { ko: "늦었다!" } };
  };
  await w.runGames();
  const done = await view(w, users[0], game);
  eq([done.status, done.result.ai.state], ["COMPLETED", "RESTING"]);
  eq((await sql`select 1 from game_ai_reviews`).length, 0);
});

scenario("한 명이라도 동의하지 않으면 툭AI에게 보내지 않는다", async (w) => {
  const { users, game } = await opened(w, "BATTLE", 3);
  await w.call(users[2], "PUT", "/me/consent", { json: { ai: false } });
  w.ai.pick = () => Promise.reject(new Error("부르면 안 된다"));
  for (const u of users) await draw(w, u, game);
  eq((await w.runGames()).worked, false);
  await voteFor(w, users[0], game, users[1]);
  await voteFor(w, users[1], game, users[0]);
  eq((await voteFor(w, users[2], game, users[1])).status, "COMPLETED"); // 기다리지 않는다
  eq((await view(w, users[0], game)).result.ai.state, "NO_CONSENT");
});

scenario("투표가 시작된 뒤 동의를 거둬도 보내지 않는다", async (w) => {
  const { users, game } = await opened(w, "BATTLE", 3);
  for (const u of users) await draw(w, u, game);
  await w.call(users[1], "PUT", "/me/consent", { json: { ai: false } });
  w.ai.pick = () => Promise.reject(new Error("부르면 안 된다"));
  await w.runGames();
  eq((await sql`select status, last_error from ai_jobs`)[0], {
    status: "SKIPPED",
    last_error: "NO_CONSENT",
  });
});

scenario("그리기 시간: 시작해야 낼 수 있고, 지나면 못 내고, 다시 열어도 늘지 않는다", async (w) => {
  const { users, game } = await opened(w, "BATTLE", 3);
  const [a, b] = users;
  eq(await w.fails(409, a, "POST", `/games/${game}/drawing`, form()), "NOT_STARTED");
  eq((await w.call(a, "POST", `/games/${game}/start`)).draw_ms_left, 60_000);
  w.now = new Date(w.now.getTime() + 33_000);
  eq((await w.call(a, "POST", `/games/${game}/start`)).draw_ms_left, 30_000);
  w.now = new Date(w.now.getTime() + 95_000);
  eq(await w.fails(409, a, "POST", `/games/${game}/drawing`, form()), "TIME_OVER");
  await w.runGames();
  eq((await view(w, a, game)).me.status, "SKIPPED");
  // 20시 직전에 시작한 그림은 받아 준다.
  w.now = new Date("2026-12-29T19:59:50+09:00");
  await w.call(b, "POST", `/games/${game}/start`);
  await w.runGames(1);
  await w.call(b, "POST", `/games/${game}/drawing`, form());
  await w.call(b, "POST", `/games/${game}/drawing`, form()); // 같은 그림 재전송
  await w.runGames(1);
  const done = await view(w, b, game);
  eq([done.status, done.result.entries.length], ["INCOMPLETE", 1]); // 한 장뿐이면 투표 없이 공개
});

scenario("4초 챌린지 완주: 순서대로 이어 그리고 툭AI가 점수를 준다", async (w) => {
  const { users, game } = await opened(w, "CHALLENGE", 3);
  const order = (await view(w, users[0], game)).players.map((p: { user_id: string }) => p.user_id);
  const strokes = { json: { strokes: [LINE, LINE] } };
  eq(await w.fails(409, order[1], "POST", `/games/${game}/start`), "TURN_NOT_ACTIVE");
  for (const [i, u] of order.entries()) {
    const mine = await view(w, u, game);
    eq([mine.me.status, mine.canvas.length, mine.draw_seconds], ["ACTIVE", i * 2, 4]);
    await w.call(u, "POST", `/games/${game}/start`);
    await w.call(u, "POST", `/games/${game}/strokes`, strokes);
    await w.call(u, "POST", `/games/${game}/strokes`, strokes); // 재전송해도 한 번만
    if (i < 2) eq((await view(w, u, game)).canvas.length, (i + 1) * 2);
  }
  eq((await w.pushes("GAME_TURN")).length, 3);
  const waiting = await view(w, users[0], game);
  eq([waiting.status, waiting.result.ai.state], ["COMPLETED", "WAITING"]);
  await w.runGames();
  const done = await view(w, users[0], game);
  eq(done.result.ai, { state: "DONE", score: 77, comment: "귀여워!" });
  eq(done.result.entries.map((e: { user_id: string }) => e.user_id), order);
});

scenario("4초 챌린지: 3시간이 지나면 건너뛰고, 아무도 안 하면 미완성", async (w) => {
  const { users, game } = await opened(w, "CHALLENGE", 2);
  const [first, second] = (await view(w, users[0], game)).players
    .map((p: { user_id: string }) => p.user_id);
  await w.runGames(179);
  eq((await view(w, first, game)).me.status, "ACTIVE");
  await w.runGames(1);
  eq((await view(w, second, game)).me.status, "ACTIVE");
  await w.call(second, "POST", `/games/${game}/start`);
  eq(
    await w.fails(422, second, "POST", `/games/${game}/strokes`, { json: { strokes: [] } }),
    "EMPTY_DRAWING",
  );
  eq((await w.call(second, "POST", `/games/${game}/skip`)).status, "INCOMPLETE");
  eq((await sql`select 1 from ai_jobs`).length, 0);
});

scenario("라이어 게임: 역할마다 다른 정보, 투표, 정체 공개", async (w) => {
  const { group, users, game } = await opened(w, "LIAR", 4);
  const views = await Promise.all(users.map((u) => view(w, u, game)));
  const liar = users[views.findIndex((v) => v.me.role === "LIAR")];
  eq(views.filter((v) => v.me.role === "LIAR").length, 1);
  for (const [i, v] of views.entries()) {
    const text = JSON.stringify(v);
    eq(text.includes("비밀낱말"), users[i] !== liar);
    eq(text.includes(HINT), users[i] === liar);
    eq(text.includes('"LIAR"'), users[i] === liar || v.mode === "LIAR");
    assert(v.players.every((p: object) => !("role" in p)));
  }
  assert(!JSON.stringify(await w.call(users[0], "GET", `/groups/${group}/games`)).includes("비밀"));
  for (const u of users) await draw(w, u, game);
  const innocent = users.find((u) => u !== liar)!;
  eq((await view(w, liar, game)).keyword, null);
  await w.fails(409, innocent, "POST", `/games/${game}/feedback`, {
    json: { kind: "SHARE", value: "REVEAL" },
  });
  for (const u of users) await voteFor(w, u, game, u === liar ? innocent : liar);
  const done = await view(w, innocent, game);
  eq([done.status, done.result.liar_caught, done.liar_hint], ["COMPLETED", true, HINT]);
  eq(entryOf(done, liar).role, "LIAR");
  eq([entryOf(done, liar).human, entryOf(done, liar).winner], [3, false]);
  await w.call(innocent, "POST", `/games/${game}/feedback`, {
    expect: 204,
    json: { kind: "HINT", value: "GOOD" },
  });
});

scenario("라이어가 안 내거나 투표가 모자라면 미완료", async (w) => {
  const { users, game } = await opened(w, "LIAR", 5);
  const [{ user_id: liar }] = await sql`
    select user_id from game_players where session_id = ${game} and role = 'LIAR'`;
  for (const u of users) {
    if (u === liar) await w.call(u, "POST", `/games/${game}/skip`);
    else await draw(w, u, game);
  }
  eq((await view(w, users[0], game)).status, "INCOMPLETE");

  await w.sql`truncate game_sessions, notification_outbox cascade`;
  await w.runGames();
  const again =
    (await w.call(users[0], "GET", `/groups/${(await sql`select id from groups`)[0].id}/games`))
      .games[0].session.session_id;
  for (const u of users) await draw(w, u, again);
  await voteFor(w, users[0], again, users[1]);
  w.now = new Date("2026-12-29T23:00:00+09:00");
  await w.runGames();
  const done = await view(w, users[0], again);
  eq([done.status, done.result.liar_caught], ["INCOMPLETE", null]);
});

scenario("그룹을 나가면 차례를 넘기고, 그 사람의 표는 기다리지 않는다", async (w) => {
  const { group, users, game } = await opened(w, "BATTLE", 4, false);
  for (const u of users.slice(0, 3)) await draw(w, u, game);
  await w.call(users[3], "DELETE", `/groups/${group}/members/${users[3]}`, { expect: 204 });
  eq((await view(w, users[0], game)).status, "VOTING");
  await voteFor(w, users[0], game, users[1]);
  await voteFor(w, users[1], game, users[0]);
  await w.call(users[2], "DELETE", `/groups/${group}/members/${users[2]}`, { expect: 204 });
  eq((await view(w, users[0], game)).status, "COMPLETED");
  await w.fails(404, users[2], "GET", `/games/${game}`);
});

scenario("동시에 돌아도 하루에 한 번만 열리고 결과도 하나다", async (w) => {
  const { group, users } = await w.group(3);
  await addGamePrompts(sql, "BATTLE");
  await w.call(users[0], "PUT", `/groups/${group}/games`, {
    json: { games: ["BATTLE"], ai_judge: false },
  });
  w.now = new Date("2026-12-29T09:00:00+09:00");
  await Promise.all([w.runGames(), w.runGames(), w.runGames(), w.runGames()]);
  const [{ id, count }] = await sql`
    select min(id::text) as id, count(*)::int as count from game_sessions`;
  eq(count, 1);
  await Promise.all(users.map((u) => draw(w, u, id)));
  const targets = [users[1], users[2], users[0]];
  await Promise.all(users.map((u, i) => voteFor(w, u, id, targets[i])));
  w.now = new Date("2026-12-29T23:00:00+09:00");
  await Promise.all([w.runGames(), w.runGames()]);
  eq((await w.pushes("GAME_CLOSED")).length, 3);
  const done = await view(w, users[0], id);
  eq(done.result.entries.filter((e: { winner: boolean }) => e.winner).length, 3); // 공동 우승
  eq(done.result.ai, null);
  // 다음 날에는 쓰지 않은 제시어로 열린다.
  w.now = new Date("2026-12-30T09:00:00+09:00");
  await w.runGames();
  eq((await sql`select distinct prompt_id from game_sessions`).length, 2);
});

scenario("게임 설정: 방장만, 인원과 시간과 제시어가 있어야 열린다", async (w) => {
  const { group, users } = await w.group(2);
  const path = `/groups/${group}/games`;
  const all = { json: { games: MODES, ai_judge: true } };
  await w.fails(403, users[1], "PUT", path, all);
  await w.fails(422, users[0], "PUT", path, { json: { games: ["X"], ai_judge: true } });
  const reasons = async () =>
    (await w.call(users[1], "GET", path)).games.map((g: { reason: string }) => g.reason);
  await w.call(users[0], "PUT", path, all);
  eq(await reasons(), ["NEED_MEMBERS", "PREPARING", "NEED_MEMBERS"]);
  await addGamePrompts(sql, "CHALLENGE", 1, "PENDING");
  eq((await w.runGames()).opened, 0); // 승인 전 제시어는 쓰지 않는다
  await sql`update game_prompts set status = 'READY'`;
  w.now = new Date("2026-12-28T18:00:00+09:00");
  eq((await w.runGames()).opened, 0);
  eq((await reasons())[1], "TOMORROW");
  w.now = new Date("2026-12-29T08:59:00+09:00");
  eq((await w.runGames()).opened, 0);
  eq((await w.runGames(1)).opened, 1);
  eq(
    (await w.call(users[0], "GET", "/groups"))[0].games_to_do +
      (await w.call(users[1], "GET", "/groups"))[0].games_to_do,
    1,
  );
});

scenario("DB가 여는 최소 인원이 앱에 알려 주는 값과 같다", async (w) => {
  for (const mode of MODES) await addGamePrompts(sql, mode);
  w.now = new Date("2026-12-28T12:00:00+09:00");
  for (const size of [2, 3, 4, 5]) {
    const { group, users } = await w.group(size);
    await w.call(users[0], "PUT", `/groups/${group}/games`, {
      json: { games: MODES, ai_judge: true },
    });
    const rows = await sql`select mode from games_to_open(${w.now}) where group_id = ${group}`;
    eq(rows.map((r) => r.mode).sort(), MODES.filter((m) => MIN_PLAYERS[m] <= size).sort());
  }
});

const made = (keyword: string, liar_hint: string | null = null): GamePrompt => ({
  category: "사물",
  keyword,
  synonyms: [],
  liar_hint,
  difficulty: "EASY",
  hint_difficulty: liar_hint ? "MEDIUM" : null,
});

scenario("제시어: 만들고 걸러서 디스코드로 한 번 알리고, 승인한 것만 쓴다", async (w) => {
  w.ai.write = (mode) =>
    Promise.resolve(
      mode === "LIAR"
        ? [made("냉장고", HINT), made("우산", "우산처럼 비 올 때 쓰는 것이다."), made("시계", HINT)]
        : [made("춤추는 문어"), made("춤추는  문어"), made("나쁜 말"), made("졸린 해")],
    );
  w.ai.review = (_, ps) =>
    Promise.resolve(ps.map((p) => p.keyword === "나쁜 말" ? "불쾌함" : null));
  w.ai.guess = (hints) => Promise.resolve(hints.map((_, i) => i ? "시계" : null));
  await sql`delete from prompts`; // 이어 그리기 제시어는 languages_test.ts에서 본다
  eq((await (await w.internal("/stock-game-prompts")).json()).queued, 3);
  eq((await (await w.internal("/stock-game-prompts")).json()).queued, 0); // 하루 한 번
  await w.runGames();
  await w.runGames();
  eq(w.discord.length, 0); // 모든 언어로 다 만들 때까지 모은다
  while ((await w.runGames()).worked) continue;
  eq(w.discord.length, 1);
  const rows = await sql`select keyword, status from game_prompts order by keyword`;
  const status = (k: string) => rows.filter((r) => r.keyword === k).map((r) => r.status);
  eq([status("냉장고"), status("시계"), status("우산")], [["PENDING"], ["REJECTED"], []]);
  eq([status("춤추는 문어").length, status("나쁜 말")], [2, ["REJECTED", "REJECTED"]]);

  const token = w.discord[0].content.match(/#([^>]+)>/)[1];
  assert(!JSON.stringify(w.discord[0]).includes("secret-webhook"));
  const review = async (method: string, auth: string, body?: object) => {
    const r = await w.app.request("http://test/api/review", {
      method,
      headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    return { status: r.status, ...(await r.json()) };
  };
  eq((await review("GET", "x.y.z")).status, 401);
  const { prompts } = await review("GET", token);
  eq(prompts.length, 5);
  const decisions = Object.fromEntries(
    prompts.map((p: { id: string; keyword: string }) => [p.id, p.keyword !== "졸린 해"]),
  );
  eq((await review("POST", token, { decisions })).left, 0);
  eq((await sql`select 1 from game_prompts where status = 'READY'`).length, 3);
  w.now = new Date(w.now.getTime() + 8 * 86_400_000);
  eq((await review("GET", token)).status, 401); // 만료
});

scenario("검수하지 않은 제시어는 3일 뒤 다시 알린다", async (w) => {
  await addGamePrompts(sql, "BATTLE", 2, "PENDING");
  await w.runGames();
  await w.runGames(60);
  eq(w.discord.length, 1);
  await w.runGames(3 * 24 * 60);
  eq(w.discord.length, 2);
});

scenario("제시어 만들기가 실패하면 간격을 두고 네 번까지만 한다", async (w) => {
  let calls = 0;
  w.ai.write = () => {
    calls++;
    return Promise.reject(new Error("down"));
  };
  await sql`insert into ai_jobs (job_key, next_attempt_at, updated_at)
    values ('prompts:BATTLE:2026-12-28', ${w.now}, ${w.now})`;
  await w.runGames();
  await w.runGames();
  eq(calls, 1);
  for (let i = 0; i < 6; i++) await w.runGames(60);
  eq(calls, 4);
  eq((await sql`select status from ai_jobs`)[0].status, "FAILED");
});

scenario("동의: 가입한 사람에게 한 번 묻고, 툭AI는 따로 고른다", async (w) => {
  const user = await w.user("하나");
  const me = await w.call(user, "GET", "/me");
  eq([me.terms_agreed, me.ai_consent], [false, false]);
  await w.fails(409, user, "PUT", "/me/consent", { json: { terms_version: 99, ai: true } });
  const saved = await w.call(user, "PUT", "/me/consent", {
    json: { terms_version: me.terms_version, ai: true },
  });
  eq([saved.terms_agreed, saved.ai_consent], [true, true]);
  const { group } = await w.group(2);
  assert(
    !JSON.stringify(
      await w.call((await sql`select owner_id from groups`)[0].owner_id, "GET", `/groups/${group}`),
    ).includes("consent"),
  );
});

scenario("안내를 보지 않은 사람이 있으면 보내지 않고, 보고 나면 다음 판부터 보낸다", async (w) => {
  const { users, game } = await opened(w, "BATTLE", 3);
  // 약관에만 동의하고 그림을 보낸다는 안내는 아직 보지 않은 사람
  await sql`update profiles set ai_consent = false, ai_consent_at = null where id = ${users[2]}`;
  const before = await w.call(users[2], "PUT", "/me/consent", { json: { terms_version: 1 } });
  eq([before.terms_agreed, before.ai_consent], [true, false]);
  for (const u of users) await draw(w, u, game);
  eq((await sql`select status from ai_jobs`)[0].status, "SKIPPED");
  const after = await w.call(users[2], "PUT", "/me/consent", {
    json: { terms_version: 1, ai: true },
  });
  eq(after.ai_consent, true);
  eq(
    (await sql`select ai_consent_at from profiles where id = ${users[2]}`)[0].ai_consent_at,
    w.now,
  );
});

scenario(
  "툭AI 동의를 거둔 사람에게는 다시 묻지 않고, 그 사람이 그린 판은 보내지 않는다",
  async (w) => {
    const { users, game } = await opened(w, "BATTLE", 3);
    const consent = async (json: Record<string, unknown>) => {
      const me = await w.call(users[2], "PUT", "/me/consent", { json });
      return [me.ai_consent, me.ai_notice_due];
    };
    const agree = { ai: true, ai_notice: 2 };
    await sql`update profiles set ai_consent = false, ai_consent_at = null where id = ${users[2]}`;
    eq(await consent({ ai: false }), [false, true]); // 동의한 적이 없으면 거둔 것이 아니다.
    eq(await consent({ ai: true }), [true, true]); // 예전 앱은 그림만 보낸다고 알렸다.
    eq(await consent(agree), [true, false]);
    eq(await consent({ ai: false }), [false, false]);
    eq(await consent({ ai: false }), [false, false]);
    eq(await consent({ terms_version: 1 }), [false, false]); // 약관에만 다시 동의해도 그대로다.
    for (const u of users) await draw(w, u, game);
    const [job] = await sql`select status, last_error from ai_jobs`;
    eq([job.status, job.last_error], ["SKIPPED", "NO_CONSENT"]);
    eq(await consent(agree), [true, false]);
  },
);
