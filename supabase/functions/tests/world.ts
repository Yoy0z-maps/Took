// 시계를 직접 돌리며 HTTP API만으로 게임을 진행하는 테스트 도우미.
import { assertEquals } from "@std/assert";
import { encode } from "fast-png";
import { createApp } from "../api/app.ts";
import { connect, type Sql } from "../api/db.ts";
import type { PushMessage, PushOutcome } from "../api/expoPush.ts";
import type { GameAi } from "../api/gameAi.ts";
import type { Version } from "../api/domain/versions.ts";
import type { Mode } from "../api/domain/games.ts";
import { type Language, LANGUAGES, TRANSLATED } from "../api/i18n.ts";
import type { Candidate } from "../api/services/prompts.ts";

const ADMIN = Deno.env.get("TEST_DB_ADMIN") ??
  "postgresql://postgres:postgres@127.0.0.1:56322/postgres";
/** 여러 작업 폴더에서 동시에 테스트하면 TEST_DB로 데이터베이스를 나눈다. */
const TEST_DB = Deno.env.get("TEST_DB") ?? "took_test";
export const PROMPTS = ["선인장", "졸린 사자", "문어"];
export const CRON = "test-cron-secret";

/** 개발 데이터를 건드리지 않도록 별도 데이터베이스에 실제 스키마 마이그레이션을 적용한다. */
export async function prepareDatabase(): Promise<Sql> {
  const admin = connect(ADMIN, 1);
  await admin`drop database if exists ${admin(TEST_DB)} with (force)`;
  await admin`create database ${admin(TEST_DB)}`;
  await admin.end();
  const sql = connect(
    `${ADMIN.replace(/\/postgres$/, `/${TEST_DB}`)}?client_min_messages=warning`,
    8,
  );
  await sql.unsafe(`
    create schema auth; create table auth.users (id uuid primary key);
    create table auth.audit_log_entries (payload json);
    create schema storage; create table storage.buckets
      (id text, name text, public bool, file_size_limit bigint, allowed_mime_types text[]);`);
  for (
    const name of [
      "20261229000000_schema",
      "20261229000300_push",
      "20261229000500_sit_out_and_comments",
      "20261229000600_avatars",
      "20261230000000_games",
      "20261230000300_account_deletion",
      "20261231000000_languages",
      "20261231000200_ai_consent_and_close_guess",
      "20261231000300_group_notify",
      "20261231000400_round_likes",
      "20270101000000_social",
      "20270102000000_blocks",
      "20270102000100_reports",
      "20270103000000_story_decorations",
    ]
  ) {
    const file = new URL(`../../migrations/${name}.sql`, import.meta.url);
    await sql.unsafe(await Deno.readTextFile(file));
  }
  return sql;
}

export function drawing(blank = false, size = 200, extraNoise = false): Uint8Array {
  const data = new Uint8Array(size * size * 4).fill(255);
  if (!blank) {
    for (let y = 40; y < size - 40; y++) {
      for (let x = 40; x < size - 40; x++) {
        const value = extraNoise ? (x * 31 + y * 17) % 256 : 0;
        data.fill(value, (y * size + x) * 4, (y * size + x) * 4 + 3);
      }
    }
  }
  return encode({ width: size, height: size, data, channels: 4, depth: 8 });
}

export const HINT = "주로 집에서 쓰고, 물건을 넣거나 꺼내는 데 활용된다.";

/** 게임 제시어. languages를 주면 그 언어로 승인된 것, PENDING이면 모든 언어로 다 써서 검수를 기다리는 것이다. */
export async function addGamePrompts(
  sql: Sql,
  mode: Mode,
  count = 3,
  status = "READY",
  languages: Language[] = [],
) {
  const all = (i: number, of: readonly Language[]) =>
    sql.json(Object.fromEntries(
      of.map((l) => [l, version(`secret${i} ${l}`, mode === "LIAR" ? `hint ${l}` : null)]),
    ) as never);
  for (let i = 0; i < count; i++) {
    await sql`
      insert into game_prompts (mode, category, keyword, liar_hint, difficulty, hint_difficulty,
        status, model, prompt_version, job_key, created_at, versions, drafts)
      values (${mode}, '가전제품', ${`비밀낱말${i}`}, ${mode === "LIAR" ? HINT : null}, 'EASY',
        ${mode === "LIAR" ? "MEDIUM" : null}, ${status}, 'test', 1, 'seed',
        '2026-12-28T00:00:00Z', ${all(i, languages)},
        ${all(i, status === "PENDING" ? TRANSLATED : [])})`;
  }
}

// deno-lint-ignore no-explicit-any
type Json = any;
interface Options {
  expect?: number;
  json?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
}

/** 한국어면 그대로, 다른 언어면 언어 이름을 붙인 코멘트 */
export const everyLanguage = (text: string) =>
  Object.fromEntries(LANGUAGES.map((l) => [l, l === "ko" ? text : `${text} ${l}`]));
export const version = (keyword: string, liar_hint: string | null = null): Version => ({
  category: "분류",
  keyword,
  aliases: [],
  liar_hint,
  note: "직역",
});

export class World {
  /** 앱의 언어를 보내는 사람. 없으면 언어를 보내지 않는 예전 앱이다. */
  languages = new Map<string, Language>();
  now = new Date("2026-12-28T12:00:00+09:00");
  names = new Map<string, string>();
  files = new Map<string, Uint8Array>();
  candidates: Candidate[] = [];
  /** Expo가 접수한 푸시와, 기기 토큰별로 정한 티켓·영수증 결과. */
  sent: PushMessage[] = [];
  pushDown = false;
  tickets = new Map<string, string>();
  receipts = new Map<string, string>();
  /** 툭AI가 할 답. 테스트마다 필요한 것만 바꾼다. */
  ai: GameAi = {
    model: "test",
    write: () => Promise.resolve([]),
    review: (_, prompts) => Promise.resolve(prompts.map(() => null)),
    guess: (hints) => Promise.resolve(hints.map(() => null)),
    localize: (_, language, concepts) =>
      Promise.resolve(concepts.map((c) => version(`${c.keyword} ${language.at(-1)}`, c.liar_hint))),
    reviewVersions: (_, __, versions) => Promise.resolve(versions.map(() => null)),
    accepts: () => Promise.resolve(false),
    isUnsafe: () => Promise.resolve(false),
    pick: (_, images) =>
      Promise.resolve({ candidate: images[0].candidate, comments: everyLanguage("멋져!") }),
    rate: () => Promise.resolve({ score: 77, comments: everyLanguage("귀여워!") }),
  };
  /** 디스코드로 보낸 메시지 */
  discord: Json[] = [];
  random = Math.random;
  /** 로그인 계정 삭제가 실패하는 상황 */
  authDown = false;
  appleCodes: string[] = [];
  app;

  constructor(readonly sql: Sql) {
    this.app = createApp({
      sql,
      store: {
        put: (key, png) => Promise.resolve(void this.files.set(key, png)),
        get: (key) => Promise.resolve(this.files.get(key)!),
        remove: (key) => Promise.resolve(void this.files.delete(key)),
      },
      verifyToken: (token) =>
        token.length === 36 ? Promise.resolve(token) : Promise.reject(new Error("bad token")),
      deleteLogin: async (user) => {
        if (this.authDown) throw new Error("auth down");
        await this.sql`delete from auth.users where id = ${user}`;
      },
      revokeApple: (code) => Promise.resolve(Boolean(this.appleCodes.push(code))),
      askLlm: () => Promise.resolve(this.candidates),
      push: {
        send: (messages) => {
          if (this.pushDown) return Promise.reject(new Error("push down"));
          return Promise.resolve(messages.map((m): PushOutcome => {
            const error = this.tickets.get(m.to);
            if (error) return { error };
            this.sent.push(m);
            return { id: `${m.to}#${this.sent.length}` };
          }));
        },
        receipts: (ids) =>
          Promise.resolve(
            new Map(ids.map((id) => [id, { id, error: this.receipts.get(id.split("#")[0]) }])),
          ),
      },
      gameAi: {
        model: "test",
        write: (...a) => this.ai.write(...a),
        review: (...a) => this.ai.review(...a),
        guess: (...a) => this.ai.guess(...a),
        localize: (...a) => this.ai.localize(...a),
        reviewVersions: (...a) => this.ai.reviewVersions(...a),
        accepts: (...a) => this.ai.accepts(...a),
        isUnsafe: (...a) => this.ai.isUnsafe(...a),
        pick: (...a) => this.ai.pick(...a),
        rate: (...a) => this.ai.rate(...a),
      },
      reviewer: {
        webhook: "https://discord.test/secret-webhook",
        page: "https://review.test/took/review/",
        post: (_, message) => Promise.resolve(void this.discord.push(message)),
      },
      cronSecret: CRON,
      now: () => this.now,
      random: Math.random,
    });
  }

  static async create(sql: Sql): Promise<World> {
    await sql`truncate profiles, groups, group_members, prompts, rounds, turns, submissions,
      nudges, comments, round_likes, game_prompts, game_sessions, game_players, game_submissions, game_votes,
      game_ai_reviews, ai_jobs, game_feedback, notification_outbox, device_tokens, push_tickets,
      friendships, posts, post_likes, post_comments, story_views, notices, blocks, reports restart identity cascade`;
    await sql`truncate auth.users cascade`;
    await sql`update app_settings set game_review_sent_at = null`;
    for (const [i, text] of PROMPTS.entries()) {
      await sql`insert into prompts (seq, text, difficulty, status)
        values (${i + 1}, ${text}, 'EASY', 'PUBLISHED')`;
    }
    return new World(sql);
  }

  request(user: string, method: string, path: string, o: Options = {}): Promise<Response> {
    const headers = new Headers({ Authorization: `Bearer ${user}`, ...o.headers });
    if (this.languages.has(user)) headers.set("X-Took-Language", this.languages.get(user)!);
    if (o.json) headers.set("Content-Type", "application/json");
    const body = o.form ?? (o.json ? JSON.stringify(o.json) : undefined);
    return Promise.resolve(
      this.app.request(`http://test/api/v1${path}`, { method, headers, body }),
    );
  }

  async call(user: string, method: string, path: string, o: Options = {}): Promise<Json> {
    const r = await this.request(user, method, path, o);
    const isJson = r.headers.get("content-type")?.includes("json");
    const value = isJson ? await r.json() : new Uint8Array(await r.arrayBuffer());
    assertEquals(r.status, o.expect ?? 200, `${method} ${path} ${JSON.stringify(value)}`);
    return value;
  }

  /** 실패해야 하는 요청의 오류 코드. */
  async fails(expect: number, user: string, method: string, path: string, o: Options = {}) {
    return (await this.call(user, method, path, { ...o, expect })).error.code as string;
  }

  async user(name: string, language?: Language): Promise<string> {
    const user = crypto.randomUUID();
    if (language) this.languages.set(user, language);
    await this.sql`insert into auth.users values (${user})`;
    this.names.set(user, name);
    await this.call(user, "PUT", "/me", { json: { nickname: name } });
    return user;
  }

  async group(
    size: number,
    languages: Language[] = [],
    time_zone?: string,
  ): Promise<{ group: string; users: string[]; code: string }> {
    const users: string[] = [];
    for (let i = 0; i < size; i++) users.push(await this.user(`친구${i}`, languages[i]));
    const { id, join_code } = await this.call(users[0], "POST", "/groups", {
      expect: 201,
      json: { name: "우리", time_zone },
    });
    for (const u of users.slice(1)) {
      await this.call(u, "POST", "/groups/join", { json: { code: join_code } });
    }
    return { group: id, users, code: join_code };
  }

  async internal(path: string, secret = CRON): Promise<Response> {
    return await this.app.request(`http://test/api/internal${path}`, {
      method: "POST",
      headers: { "x-cron-secret": secret },
    });
  }

  /** 시간을 보내고 예약 작업을 한 번 돌린다. 새로 열린 라운드 수를 돌려준다. */
  async tick(hours = 0): Promise<number> {
    this.now = new Date(this.now.getTime() + hours * 3_600_000);
    return (await (await this.internal("/open-rounds")).json()).opened;
  }

  /** 시간을 보내고 새 게임 예약 작업을 한 번 돌린다. */
  async runGames(minutes = 0): Promise<Json> {
    this.now = new Date(this.now.getTime() + minutes * 60_000);
    return await (await this.internal("/run-games")).json();
  }

  /** 시간을 보내고 푸시 발송 작업을 한 번 돌린다. */
  async deliver(minutes = 0): Promise<Json> {
    this.now = new Date(this.now.getTime() + minutes * 60_000);
    return await (await this.internal("/send-pushes")).json();
  }

  /** 이 사람의 새 기기를 등록하고 토큰을 돌려준다. */
  async device(user: string): Promise<string> {
    const token = `ExponentPushToken[${crypto.randomUUID()}]`;
    await this.call(user, "PUT", "/me/device", { expect: 204, json: { token } });
    return token;
  }

  current = (group: string, user: string) =>
    this.call(user, "GET", `/groups/${group}/rounds/current`);

  async order(group: string, user: string): Promise<string[]> {
    return (await this.current(group, user)).steps.map((s: Json) => s.user_id);
  }

  async play(
    group: string,
    user: string,
    o: { answer?: string; expect?: number; key?: string } = {},
  ): Promise<Json> {
    const { turn_id, role } = (await this.current(group, user)).my_turn;
    const headers = { "Idempotency-Key": o.key ?? crypto.randomUUID() };
    if (role === "DRAW") return this.draw(user, turn_id, drawing(), { ...o, headers });
    return this.call(user, "POST", `/turns/${turn_id}/text`, {
      expect: o.expect,
      headers,
      json: { text: o.answer ?? "모르겠다" },
    });
  }

  draw(user: string, turn: string, png: Uint8Array, o: Options = {}): Promise<Json> {
    const form = new FormData();
    form.set("file", new File([png as BlobPart], "d.png", { type: "image/png" }));
    return this.call(user, "POST", `/turns/${turn}/drawing`, {
      expect: o.expect,
      form,
      headers: o.headers ?? { "Idempotency-Key": "12345678" },
    });
  }

  pushes(kind: string): Promise<Json[]> {
    return this.sql`select * from notification_outbox where kind = ${kind} order by id`;
  }
}
