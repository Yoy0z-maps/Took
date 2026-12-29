import { assert, assertEquals as eq } from "@std/assert";
import { answerKey } from "../api/domain/text.ts";
import type { Version } from "../api/domain/versions.ts";
import { findVersionProblem, waitingForReview } from "../api/services/localize.ts";
import { ERRORS, type Language, LANGUAGES, MODE_NAMES, PUSH, TRANSLATED } from "../api/i18n.ts";
import { addGamePrompts, prepareDatabase, version, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });

const bodies = async (user: string) =>
  (await sql`select payload->>'body' as body from notification_outbox
    where recipient_id = ${user} order by id`).map((r) => r.body);

Deno.test("모든 문구는 빈 곳이 없고 채울 자리가 언어마다 같다", () => {
  for (const [key, texts] of Object.entries({ ...ERRORS, ...PUSH, ...MODE_NAMES })) {
    const slots = (t: string) => (t.match(/\{\w+\}/g) ?? []).sort();
    for (const l of LANGUAGES) {
      assert(texts[l].trim(), `${key} ${l}`);
      eq(slots(texts[l]), slots(texts.ko), `${key} ${l}`);
      if (l !== "ko") assert(!/[가-힣]/.test(texts[l]), `${key} ${l}`);
    }
  }
});

scenario("한 그룹에서 같은 제시어를 각자 자기 언어로 보고 어느 언어로든 맞힌다", async (w) => {
  const all = Object.fromEntries(TRANSLATED.map((l) => [l, version(`cactus ${l}`)]));
  await sql`update prompts set versions = ${sql.json({ ...all, en: version("Cactus") } as never)}`;
  const { group, users } = await w.group(2, ["en", "ja"]);
  await w.tick(21);
  const [first, second] = await w.order(group, users[0]);
  const shown = first === users[0] ? "Cactus" : "cactus ja";
  eq((await w.current(group, first)).prompt, shown);
  eq((await w.call(first, "GET", `/groups/${group}/widget`)).text, shown);
  const { turn_id } = (await w.current(group, first)).my_turn;
  eq((await w.call(first, "GET", `/turns/${turn_id}/input`)).text, shown);
  await w.play(group, first);
  await w.play(group, second, { answer: "the cactus" });
  for (const [user, text] of [[users[0], "Cactus"], [users[1], "cactus ja"]]) {
    const [round] = await w.call(user, "GET", `/groups/${group}/rounds`);
    eq([round.prompt, round.guessed_correctly], [text, true]);
  }
  eq((await bodies(users[0])).at(-1), PUSH.ROUND_COMPLETED.en);
  eq((await bodies(users[1])).at(-1), PUSH.ROUND_COMPLETED.ja);
});

scenario("언어를 보내지 않는 예전 앱은 모두 한국어다", async (w) => {
  const { group, users } = await w.group(2);
  await w.tick(21);
  const [first] = await w.order(group, users[0]);
  eq((await w.current(group, first)).prompt, "선인장");
  eq(await bodies(first), [PUSH.YOUR_TURN.ko]);
  const failed = await w.call(first, "POST", `/groups/${group}/nudge`, { expect: 409 });
  eq(failed.error.message, "지금은 내 차례예요!");
});

scenario("오류와 알림은 앱의 언어로, 모르는 언어는 영어로 답한다", async (w) => {
  const user = await w.user("Mina", "zh-Hant");
  const joining = async () =>
    (await w.call(user, "POST", "/groups/join", { expect: 404, json: { code: "ZZZZZZ" } })).error;
  eq(await joining(), { code: "INVALID_JOIN_CODE", message: ERRORS.INVALID_JOIN_CODE["zh-Hant"] });
  w.languages.set(user, "fr" as Language);
  eq((await joining()).message, ERRORS.INVALID_JOIN_CODE.en);
  const long = { expect: 422, json: { nickname: "x".repeat(21) } };
  eq(
    (await w.call(user, "PUT", "/me", long)).error.message,
    "Nicknames must be 1 to 20 characters.",
  );
  // 앱을 켤 때 언어가 바뀌면 알림도 그 언어로 간다.
  const saved = async () =>
    (await sql`select language from profiles where id = ${user}`)[0].language;
  eq(await saved(), "zh-Hant");
  w.languages.set(user, "ja");
  await w.call(user, "GET", "/me");
  eq(await saved(), "ja");
  w.languages.delete(user);
  await w.call(user, "GET", "/me");
  eq(await saved(), "ja");
});

scenario("그룹은 만든 지역의 09:00에 열리고, 모르는 시간대면 한국이다", async (w) => {
  const NY = "America/New_York";
  w.now = new Date("2026-12-28T20:00:00-05:00"); // 한국은 29일 오전 10시
  const { group, users } = await w.group(2, ["en", "en"], NY);
  const detail = await w.call(users[0], "GET", `/groups/${group}`);
  eq([detail.current_prompt_seq, detail.day], [1, 1]);
  eq(detail.next_open_at, new Date("2026-12-29T09:00:00-05:00").toISOString());
  eq(await w.tick(12), 0);
  eq(await w.tick(1), 1);

  await addGamePrompts(sql, "CHALLENGE", 3, "READY", ["en"]);
  await w.call(users[0], "PUT", `/groups/${group}/games`, {
    json: { games: ["CHALLENGE"], ai_judge: true },
  });
  w.now = new Date("2026-12-30T08:59:00-05:00");
  eq((await w.runGames()).opened, 0);
  const before = await w.call(users[0], "GET", `/groups/${group}/games`);
  eq(before.games[0].reason, "BEFORE_OPEN");
  eq(before.opens_at, new Date("2026-12-30T09:00:00-05:00").toISOString());
  eq((await w.runGames(1)).opened, 1);
  const [session] = await sql`select round_date::text, submit_deadline from game_sessions`;
  eq(session.round_date, "2026-12-30");
  eq(session.submit_deadline, new Date("2026-12-31T00:00:00-05:00"));

  for (const zone of ["Moon/Base", "+09:00", "", 3, null]) {
    const made = await w.call(users[0], "POST", "/groups", {
      expect: 201,
      json: { name: "x", time_zone: zone },
    });
    eq((await sql`select time_zone from groups where id = ${made.id}`)[0].time_zone, "Asia/Seoul");
  }
});

scenario("게임은 그룹의 모든 언어로 쓸 수 있는 제시어로만 연다", async (w) => {
  const { group, users } = await w.group(2, ["ko", "ja"]);
  await w.call(users[0], "PUT", `/groups/${group}/games`, {
    json: { games: ["CHALLENGE"], ai_judge: true },
  });
  w.now = new Date("2026-12-29T09:00:00+09:00");
  await addGamePrompts(sql, "CHALLENGE", 2, "READY", ["en"]);
  eq((await w.runGames()).opened, 0);
  await sql`update game_prompts set versions = versions || '{"ja": null}'`;
  eq((await w.runGames()).opened, 0);
  await sql`update game_prompts set versions = versions || ${
    sql.json({ ja: version("ひみつ") } as never)
  }`;
  eq((await w.runGames()).opened, 1);
  const { games } = await w.call(users[1], "GET", `/groups/${group}/games`);
  const seen = async (u: string) =>
    (await w.call(u, "GET", `/games/${games[0].session.session_id}`)).keyword;
  eq(await seen(users[1]), "ひみつ");
  assert((await seen(users[0])).startsWith("비밀낱말"));
});

/** 두 사람이 4초 챌린지를 끝까지 그린다. */
async function challenge(w: World, languages: Language[], zone: string) {
  const { group, users } = await w.group(2, languages, zone);
  await addGamePrompts(sql, "CHALLENGE", 3, "READY", [...TRANSLATED]);
  for (const u of users) {
    await w.call(u, "PUT", "/me/consent", { json: { terms_version: 1, ai: true } });
  }
  await w.call(users[0], "PUT", `/groups/${group}/games`, {
    json: { games: ["CHALLENGE"], ai_judge: true },
  });
  w.now = new Date("2026-12-29T12:00:00+09:00");
  eq((await w.runGames()).opened, 1);
  const { games, ai_available } = await w.call(users[0], "GET", `/groups/${group}/games`);
  const game = games[0].session.session_id;
  for (let i = 0; i < 2; i++) {
    for (const u of users) {
      const { me } = await w.call(u, "GET", `/games/${game}`);
      if (me.status !== "ACTIVE") continue;
      await w.call(u, "POST", `/games/${game}/start`);
      const strokes = [{ color: "#2B2118", width: 28, points: [100, 100, 500, 500] }];
      await w.call(u, "POST", `/games/${game}/strokes`, { json: { strokes } });
    }
  }
  await w.runGames();
  const ai = async (u: string) => (await w.call(u, "GET", `/games/${game}`)).result.ai;
  return { users, ai, ai_available };
}

scenario("툭AI는 그룹이 쓰는 언어로만 코멘트를 따로 쓴다", async (w) => {
  const asked: unknown[] = [];
  w.ai.rate = (keywords, _, languages) => {
    asked.push([Object.keys(keywords).sort(), [...languages].sort()]);
    return Promise.resolve({ score: 50, comments: { en: "Nice blob.", ja: "もはや芸術。" } });
  };
  const { users, ai, ai_available } = await challenge(w, ["en", "ja"], "Asia/Tokyo");
  eq(asked, [[["en", "ja", "ko"], ["en", "ja"]]]);
  eq([(await ai(users[0])).comment, (await ai(users[1])).comment], ["Nice blob.", "もはや芸術。"]);
  w.languages.set(users[0], "zh-Hans");
  eq((await ai(users[0])).comment, "Nice blob.");
  eq(ai_available, true);
});

scenario("OpenAI를 제공할 수 없는 지역의 그룹에서는 툭AI를 부르지 않는다", async (w) => {
  const { users, ai, ai_available } = await challenge(w, ["zh-Hant", "zh-Hant"], "Asia/Hong_Kong");
  eq([await ai(users[0]), ai_available], [null, false]);
  eq((await sql`select 1 from ai_jobs where job_key like 'judge:%'`).length, 0);
});

const reviewWith = (w: World) => {
  const token = w.discord.at(-1).content.match(/#([^>]+)>/)[1];
  return async (method: string, body?: object) => {
    const r = await w.app.request("http://test/api/review", {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    return await r.json();
  };
};

scenario("새 제시어는 모든 언어로 다시 쓴 뒤 한 번에 검수하고 바로 내보낸다", async (w) => {
  await sql`update prompts set versions = ${
    sql.json(Object.fromEntries(TRANSLATED.map((l) => [l, version(l)])) as never)
  }`;
  const make = (text: string, difficulty: "EASY" | "NORMAL") => ({ text, difficulty, aliases: [] });
  w.candidates = [
    ...["우산", "감자", "로봇", "사자"].map((t) => make(t, "EASY")),
    ...["졸린 곰", "화난 무", "작은 배"].map((t) => make(t, "NORMAL")),
  ];
  const tries = new Map<string, number>();
  w.ai.localize = (kind, language, concepts) => {
    eq(kind, "RELAY");
    tries.set(language, (tries.get(language) ?? 0) + 1);
    return Promise.resolve(concepts.map((c) =>
      // 감자는 일본어로 살릴 수 없고, 로봇은 영어로 처음 한 번 길이가 맞지 않는다.
      c.keyword === "감자" && language === "ja" ? null : version(
        c.keyword === "로봇" && language === "en" && tries.get("en") === 1
          ? "x".repeat(41)
          : `${c.keyword} ${language}`,
      )
    ));
  };
  await w.internal("/generate-prompts");
  while ((await w.runGames()).worked) continue;
  eq(w.discord.length, 0); // 로봇의 영어가 아직 없다
  await w.runGames(5);
  while ((await w.runGames()).worked) continue;
  eq([tries.get("en"), w.discord.length], [2, 1]);
  const review = reviewWith(w);
  const { prompts, languages } = await review("GET");
  eq([prompts.length, languages], [6, [...LANGUAGES]]);
  eq(prompts[0].versions.ja.keyword, `${prompts[0].keyword} ja`);
  const decisions = Object.fromEntries(
    prompts.map((p: { id: string; keyword: string }) => [p.id, p.keyword !== "우산"]),
  );
  eq((await review("POST", { decisions })).left, 0);
  const rows = await sql`select text, status, seq from prompts where id > 3 order by id`;
  const by = (status: string) => rows.filter((r) => r.status === status);
  eq(by("REJECTED").map((r) => r.text).sort(), ["감자", "우산"]);
  eq(by("PUBLISHED").map((r) => r.seq), [4, 5, 6, 7, 8]);
});

scenario("이미 쓰는 제시어에도 언어를 더하고, 버려도 한국어로는 계속 쓴다", async (w) => {
  await addGamePrompts(sql, "LIAR", 2);
  await w.internal("/stock-game-prompts");
  await sql`delete from ai_jobs where job_key like 'prompts:%'`;
  while ((await w.runGames()).worked) continue;
  // 기본 답의 힌트는 한국어 그대로라 통과한다.
  const review = reviewWith(w);
  const { prompts } = await review("GET");
  eq(prompts.map((p: { added: boolean }) => p.added), Array(5).fill(true));
  const ids: string[] = prompts.map((p: { id: string }) => p.id);
  const kept = ids.find((id) => id.startsWith("RELAY:"));
  const decisions = Object.fromEntries(ids.map((id) => [id, id === kept]));
  eq((await review("POST", { decisions })).left, 0);
  eq((await sql`select 1 from game_prompts where status = 'READY'`).length, 2);
  eq((await sql`select 1 from game_prompts where versions->'en' = 'null'`).length, 2);
  eq((await sql`select 1 from prompts where status = 'PUBLISHED'`).length, 3);
  eq((await sql`select 1 from prompts where jsonb_typeof(versions->'en') = 'object'`).length, 1);
  // 버린 것을 다시 쓰지 않는다.
  await sql`delete from ai_jobs`;
  eq((await (await w.internal("/stock-game-prompts")).json()).queued, 3); // 모자란 새 제시어를 만드는 일만
  eq((await sql`select 1 from ai_jobs where job_key like 'localize:%'`).length, 0);
});

scenario("탈퇴한 친구와 지운 그림도 보는 사람의 언어로 보인다", async (w) => {
  const { group, users } = await w.group(3, ["en", "en", "en"]);
  await w.tick(21);
  const order = await w.order(group, users[0]);
  for (const u of order) await w.play(group, u);
  await w.call(order[0], "POST", "/me/delete", { json: {} });
  eq((await sql`select language from profiles where id = ${order[0]}`)[0].language, "ko");
  const [round] = await w.call(order[1], "GET", `/groups/${group}/rounds`);
  const read = async () =>
    (await w.call(order[1], "GET", `/rounds/${round.round_id}/result`)).steps[0];
  eq([(await read()).nickname, (await read()).text], ["Former friend", "This drawing was deleted"]);
  w.languages.delete(order[1]);
  eq([(await read()).nickname, (await read()).text], ["탈퇴한 친구", "지운 그림이에요"]);
});

Deno.test({
  name: "처음 내보낸 제시어의 언어별 초안은 규칙을 지키고 검수 전에는 보이지 않는다",
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    await World.create(sql);
    await sql`truncate prompts restart identity cascade`;
    for (const name of ["20261229000100_first_prompts", "20261231000100_first_prompt_versions"]) {
      await sql.unsafe(
        await Deno.readTextFile(new URL(`../../migrations/${name}.sql`, import.meta.url)),
      );
    }
    const rows = await sql<{ text: string; drafts: Record<string, Version>; versions: object }[]>`
      select text, drafts, versions from prompts order by seq`;
    eq(rows.length, 14);
    for (const l of TRANSLATED) {
      for (const { text, drafts, versions } of rows) {
        eq(versions, {});
        eq(findVersionProblem("RELAY", l, drafts[l]), null, `${text} ${l}`);
        assert(drafts[l].note, `${text} ${l}`);
      }
      const answers = rows.flatMap((
        r,
      ) => [...new Set([r.drafts[l].keyword, ...r.drafts[l].aliases].map(answerKey))]);
      eq(new Set(answers).size, answers.length, l); // 다른 제시어의 답과 겹치지 않는다
    }
    eq((await waitingForReview(sql)).length, 14);
  },
});
