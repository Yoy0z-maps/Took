import { type Context, Hono } from "hono";
import { cors } from "hono/cors";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { RevokeApple } from "./apple.ts";
import { authenticate, type VerifyToken } from "./auth.ts";
import type { Sql } from "./db.ts";
import { readDecorations } from "./domain/decorations.ts";
import { MAX_BYTES, processDrawing } from "./domain/drawing.ts";
import { parseStrokes } from "./domain/games.ts";
import { rasterize } from "./domain/raster.ts";
import { DomainError, invalid, notFound } from "./errors.ts";
import { ERRORS, type Language, parseLanguage } from "./i18n.ts";
import type { PushService } from "./expoPush.ts";
import type { GameAi } from "./gameAi.ts";
import { requireMember } from "./services/access.ts";
import * as accounts from "./services/accounts.ts";
import { runNextJob } from "./services/aiJobs.ts";
import * as avatars from "./services/avatars.ts";
import * as blocks from "./services/blocks.ts";
import * as comments from "./services/comments.ts";
import { BLOCKED_DRAWING, requireSafeDrawing } from "./services/filter.ts";
import * as friends from "./services/friends.ts";
import { stockPrompts } from "./services/gamePrompts.ts";
import * as gameReview from "./services/gameReview.ts";
import * as games from "./services/games.ts";
import { setLike } from "./services/likes.ts";
import * as gameViews from "./services/gameViews.ts";
import * as groups from "./services/groups.ts";
import * as notices from "./services/notices.ts";
import * as posts from "./services/posts.ts";
import { type AskLlm, generateWeek } from "./services/prompts.ts";
import * as pushes from "./services/pushes.ts";
import * as reports from "./services/reports.ts";
import { openRoundIfDue, sitOut } from "./services/rounds.ts";
import * as turns from "./services/turns.ts";
import * as viewing from "./services/viewing.ts";
import type { DrawingStore } from "./storage.ts";

export interface Deps {
  sql: Sql;
  store: DrawingStore;
  verifyToken: VerifyToken;
  deleteLogin: accounts.DeleteLogin;
  revokeApple: RevokeApple;
  askLlm: AskLlm;
  gameAi: GameAi;
  reviewer: gameReview.Reviewer;
  push: PushService;
  cronSecret: string;
  now: () => Date;
  random: () => number;
}

type Env = { Variables: { userId: string; language: Language } };
/** 앱이 화면에 쓰는 언어. 보내지 않는 예전 앱은 한국어다. */
const languageHeader = (c: Context) => parseLanguage(c.req.header("X-Took-Language"));
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function id(c: Context, name: string): string {
  const value = c.req.param(name) ?? "";
  if (!UUID.test(value)) throw notFound();
  return value.toLowerCase();
}

async function body(c: Context): Promise<Record<string, unknown>> {
  const value = await c.req.json().catch(() => null);
  if (!value || typeof value !== "object") throw invalid(ERRORS.BAD_REQUEST);
  return value;
}

function idempotencyKey(c: Context): string {
  const key = c.req.header("Idempotency-Key") ?? "";
  if (key.length < 8 || key.length > 64) throw invalid(ERRORS.KEY_REQUIRED);
  return key;
}

async function uploadedFile(c: Context): Promise<Uint8Array> {
  if (Number(c.req.header("Content-Length") ?? 0) > MAX_BYTES + 10_000) {
    throw new DomainError(413, "FILE_TOO_LARGE", ERRORS.FILE_TOO_LARGE);
  }
  const { file } = await c.req.parseBody().catch(() => ({ file: null }));
  if (!(file instanceof File)) throw invalid(ERRORS.FILE_REQUIRED);
  return new Uint8Array(await file.arrayBuffer());
}

/** 폼에 글자로 담아 보낸 JSON. */
function parsed(value: unknown): unknown {
  try {
    return JSON.parse(String(value));
  } catch {
    throw invalid(ERRORS.BAD_REQUEST);
  }
}

const png = (data: Uint8Array) =>
  new Response(data as BodyInit, {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store" },
  });

export function createApp({ sql, store, now, random, ...deps }: Deps) {
  const v1 = new Hono<Env>();
  v1.use(async (c, next) => {
    c.set("userId", await authenticate(c.req.header("Authorization"), deps.verifyToken));
    c.set("language", languageHeader(c) ?? "ko");
    await next();
  });

  const requireSafe = (c: Context<Env>, image: Uint8Array) =>
    requireSafeDrawing(
      sql,
      deps.gameAi,
      c.get("userId"),
      c.req.header("X-Took-Time-Zone"),
      image,
    );
  // 검사를 기다리는 동안 그룹을 잠그지 않도록 저장하기 전에 확인한다.
  const safeDrawing = async (c: Context<Env>) => {
    const drawing = processDrawing(await uploadedFile(c));
    await requireSafe(c, drawing.original);
    return drawing;
  };
  /** 시간을 재는 게임에서 그림이 걸리면 다시 시작할 수 있게 한다. */
  const orStartOver = async <T>(c: Context<Env>, check: Promise<T>): Promise<T> => {
    try {
      return await check;
    } catch (e) {
      if (e instanceof DomainError && e.code === BLOCKED_DRAWING) {
        await sql.begin((tx) => games.startOver(tx, c.get("userId"), id(c, "game"), now()));
      }
      throw e;
    }
  };

  v1.get("/me", async (c) => {
    await groups.saveLanguage(sql, c.get("userId"), languageHeader(c));
    return c.json(await groups.myAccount(sql, c.get("userId")));
  });
  v1.put("/me", async (c) => {
    const nickname = groups.cleanName((await body(c)).nickname, 20, ERRORS.NICKNAME_LENGTH);
    await groups.saveProfile(sql, c.get("userId"), nickname);
    await groups.saveLanguage(sql, c.get("userId"), languageHeader(c));
    return c.json(await groups.myAccount(sql, c.get("userId")));
  });
  // apple_code는 Apple로 로그인한 사람이 지우기 직전에 다시 확인하고 받은 코드다.
  v1.post("/me/delete", async (c) => {
    const { apple_code } = await body(c);
    const revoked = typeof apple_code === "string" && await deps.revokeApple(apple_code);
    await accounts.deleteAccount(sql, store, deps.deleteLogin, c.get("userId"), now());
    return c.json({ apple_revoked: revoked });
  });
  v1.put("/me/avatar", async (c) => {
    await avatars.setAvatar(sql, store, c.get("userId"), await uploadedFile(c));
    return c.json(await groups.myAccount(sql, c.get("userId")));
  });
  v1.delete("/me/avatar", async (c) => {
    await avatars.setAvatar(sql, store, c.get("userId"), null);
    return c.json(await groups.myAccount(sql, c.get("userId")));
  });
  v1.put("/me/consent", async (c) => {
    const { terms_version, ai, ai_notice } = await body(c);
    await groups.saveConsent(sql, c.get("userId"), terms_version, ai, ai_notice, now());
    return c.json(await groups.myAccount(sql, c.get("userId")));
  });
  v1.get(
    "/me/drawings",
    async (c) => c.json(await viewing.myDrawings(sql, c.get("userId"), c.get("language"))),
  );
  v1.get("/avatars/:avatar", async (c) => {
    const response = png(await store.get(await avatars.avatarKey(sql, id(c, "avatar"))));
    response.headers.set("Cache-Control", "private, max-age=604800, immutable");
    return response;
  });

  // 이 기기의 푸시 토큰. 앱을 켤 때마다 등록하고 로그아웃할 때 지운다.
  v1.put("/me/device", async (c) => {
    const token = pushes.deviceToken((await body(c)).token);
    await sql.begin((tx) => pushes.saveDevice(tx, c.get("userId"), token, now()));
    return c.body(null, 204);
  });
  v1.delete("/me/device", async (c) => {
    await pushes.removeDevice(sql, c.get("userId"), pushes.deviceToken((await body(c)).token));
    return c.body(null, 204);
  });

  v1.get("/groups", async (c) => c.json(await viewing.myGroups(sql, c.get("userId"), now())));
  v1.post("/groups", async (c) => {
    const { name: raw, time_zone } = await body(c);
    const name = groups.cleanName(raw, 30, ERRORS.GROUP_NAME_LENGTH);
    const zone = await groups.groupZone(sql, time_zone);
    const groupId = await sql.begin((tx) =>
      groups.createGroup(tx, c.get("userId"), name, zone, now())
    );
    return c.json(await viewing.groupDetail(sql, c.get("userId"), groupId, now()), 201);
  });
  v1.post("/groups/join", async (c) => {
    const { code } = await body(c);
    const groupId = await sql.begin((tx) => groups.joinGroup(tx, c.get("userId"), code, now()));
    return c.json(await viewing.groupDetail(sql, c.get("userId"), groupId, now()));
  });
  v1.get("/groups/:group", async (c) => {
    await requireMember(sql, id(c, "group"), c.get("userId"));
    return c.json(await viewing.groupDetail(sql, c.get("userId"), id(c, "group"), now()));
  });
  v1.post("/groups/:group/join-code", async (c) => {
    await sql.begin((tx) => groups.rotateCode(tx, c.get("userId"), id(c, "group")));
    return c.json(await viewing.groupDetail(sql, c.get("userId"), id(c, "group"), now()));
  });
  v1.put("/groups/:group/notify", async (c) => {
    const { on } = await body(c);
    await groups.setNotify(sql, c.get("userId"), id(c, "group"), on);
    return c.json(await viewing.groupDetail(sql, c.get("userId"), id(c, "group"), now()));
  });
  v1.put("/groups/:group/home", async (c) => {
    const { on } = await body(c);
    await groups.setOnHome(sql, c.get("userId"), id(c, "group"), on);
    return c.json(await viewing.groupDetail(sql, c.get("userId"), id(c, "group"), now()));
  });
  // 본인 ID면 탈퇴, 다른 멤버의 ID면 방장의 내보내기.
  v1.delete("/groups/:group/members/:member", async (c) => {
    await sql.begin((tx) =>
      groups.removeMember(tx, c.get("userId"), id(c, "group"), id(c, "member"), now())
    );
    return c.body(null, 204);
  });

  v1.get(
    "/groups/:group/rounds/current",
    async (c) =>
      c.json(
        await viewing.currentRoundView(
          sql,
          c.get("userId"),
          id(c, "group"),
          now(),
          c.get("language"),
        ),
      ),
  );
  v1.get(
    "/groups/:group/rounds",
    async (c) =>
      c.json(await viewing.history(sql, c.get("userId"), id(c, "group"), c.get("language"))),
  );
  v1.get(
    "/groups/:group/widget",
    async (c) =>
      c.json(await viewing.widget(sql, c.get("userId"), id(c, "group"), c.get("language"))),
  );
  v1.post("/groups/:group/nudge", async (c) => {
    const next = await sql.begin((tx) => turns.nudge(tx, c.get("userId"), id(c, "group"), now()));
    return c.json({ next_available_at: next });
  });
  // 이 사람 없이 끝낼 수 없으면 rest_until까지 쉰다. 아니면 null이고 차례가 넘어간다.
  v1.post("/groups/:group/sit-out", async (c) => {
    const until = await sql.begin((tx) => sitOut(tx, c.get("userId"), id(c, "group"), now()));
    return c.json({ rest_until: until });
  });
  v1.get(
    "/rounds/:round/result",
    async (c) =>
      c.json(await viewing.result(sql, c.get("userId"), id(c, "round"), c.get("language"))),
  );

  v1.put("/rounds/:round/like", async (c) => {
    await setLike(sql, c.get("userId"), id(c, "round"), true, now());
    return c.body(null, 204);
  });
  v1.delete("/rounds/:round/like", async (c) => {
    await setLike(sql, c.get("userId"), id(c, "round"), false, now());
    return c.body(null, 204);
  });
  v1.get(
    "/rounds/:round/comments",
    async (c) => c.json(await comments.listComments(sql, c.get("userId"), id(c, "round"))),
  );
  // 댓글 ID는 앱이 만들어 보낸다.
  v1.put("/rounds/:round/comments/:comment", async (c) => {
    const { text } = await body(c);
    await comments.addComment(
      sql,
      c.get("userId"),
      id(c, "round"),
      id(c, "comment"),
      text,
      now(),
    );
    return c.body(null, 204);
  });
  v1.delete("/comments/:comment", async (c) => {
    await comments.removeComment(sql, c.get("userId"), id(c, "comment"));
    return c.body(null, 204);
  });

  v1.get("/turns/:turn/input", async (c) => {
    const { turn, text } = await turns.getInput(
      sql,
      c.get("userId"),
      id(c, "turn"),
      c.get("language"),
    );
    return c.json(viewing.turnInputView(turn, text));
  });
  v1.post("/turns/:turn/text", async (c) => {
    const [key, { text }] = [idempotencyKey(c), await body(c)];
    if (typeof text !== "string") throw invalid(ERRORS.TEXT_REQUIRED);
    // AI를 기다리는 동안 그룹을 잠그지 않도록 제출하기 전에 묻는다.
    const close = await turns.isClose(sql, deps.gameAi, c.get("userId"), id(c, "turn"), text);
    const done = await sql.begin((tx) =>
      turns.submit(tx, store, c.get("userId"), id(c, "turn"), text, key, now(), close)
    );
    return c.json({ round_id: done.roundId, round_status: done.status });
  });
  v1.post("/turns/:turn/drawing", async (c) => {
    const key = idempotencyKey(c);
    const drawing = await safeDrawing(c);
    const done = await sql.begin((tx) =>
      turns.submit(tx, store, c.get("userId"), id(c, "turn"), drawing, key, now())
    );
    return c.json({ round_id: done.roundId, round_status: done.status });
  });

  v1.get("/drawings/:turn", async (c) =>
    png(
      await store.get(await viewing.drawingKey(sql, c.get("userId"), id(c, "turn"), false)),
    ));
  v1.get("/drawings/:turn/blurred", async (c) =>
    png(
      await store.get(await viewing.drawingKey(sql, c.get("userId"), id(c, "turn"), true)),
    ));

  // 그림 대결, 4초 챌린지, 라이어 게임
  v1.get(
    "/groups/:group/games",
    async (c) => c.json(await gameViews.todayGames(sql, c.get("userId"), id(c, "group"), now())),
  );
  v1.put("/groups/:group/games", async (c) => {
    const { games: enabled, ai_judge } = await body(c);
    await sql.begin((tx) => games.setGames(tx, c.get("userId"), id(c, "group"), enabled, ai_judge));
    return c.json(await gameViews.todayGames(sql, c.get("userId"), id(c, "group"), now()));
  });
  v1.get(
    "/groups/:group/games/history",
    async (c) =>
      c.json(await gameViews.gameHistory(sql, c.get("userId"), id(c, "group"), c.get("language"))),
  );
  const gameView = async (c: Context<Env>) =>
    c.json(await gameViews.gameView(sql, c.get("userId"), id(c, "game"), now(), c.get("language")));
  v1.get("/games/:game", gameView);
  v1.post("/games/:game/start", async (c) => {
    return c.json(
      await sql.begin((tx) => games.start(tx, c.get("userId"), id(c, "game"), now())),
    );
  });
  v1.post("/games/:game/drawing", async (c) => {
    const drawing = await orStartOver(c, safeDrawing(c));
    await sql.begin((tx) =>
      games.submitGame(tx, store, c.get("userId"), id(c, "game"), drawing, now())
    );
    return await gameView(c);
  });
  v1.post("/games/:game/strokes", async (c) => {
    const strokes = parseStrokes((await body(c)).strokes);
    await orStartOver(c, requireSafe(c, rasterize(strokes, 512)));
    await sql.begin((tx) =>
      games.submitGame(tx, store, c.get("userId"), id(c, "game"), strokes, now())
    );
    return await gameView(c);
  });
  v1.post("/games/:game/skip", async (c) => {
    await sql.begin((tx) => games.skip(tx, c.get("userId"), id(c, "game"), now()));
    return await gameView(c);
  });
  v1.post("/games/:game/vote", async (c) => {
    const { candidate } = await body(c);
    await sql.begin((tx) =>
      games.vote(tx, c.get("userId"), id(c, "game"), String(candidate), now())
    );
    return await gameView(c);
  });
  v1.post("/games/:game/feedback", async (c) => {
    const { kind, value } = await body(c);
    if (kind === "REPORT") { // 이유를 묻지 않는 예전 앱
      const old = { kind: "GAME", target_id: value, reason: "OTHER" };
      await reports.report(sql, c.get("userId"), old, now());
      return c.body(null, 204);
    }
    await gameViews.addFeedback(sql, c.get("userId"), id(c, "game"), kind, value, now());
    return c.body(null, 204);
  });
  v1.get("/games/:game/drawings/:drawing", async (c) =>
    png(
      await store.get(
        await gameViews.gameDrawingKey(sql, c.get("userId"), id(c, "game"), id(c, "drawing")),
      ),
    ));

  // 친구
  const me = (c: Context<Env>) => c.get("userId");
  v1.get("/friends", async (c) => c.json(await friends.listFriends(sql, me(c))));
  v1.post("/friends", async (c) => {
    const other = await friends.ownerOfCode(sql, me(c), (await body(c)).code);
    const relation = await sql.begin((tx) => friends.befriend(tx, me(c), other, now()));
    return c.json({ user_id: other, relation });
  });
  v1.put("/friends/:user", async (c) => {
    const other = id(c, "user");
    const relation = await sql.begin((tx) => friends.befriend(tx, me(c), other, now()));
    return c.json({ user_id: other, relation });
  });
  v1.delete("/friends/:user", async (c) => {
    await friends.unfriend(sql, me(c), id(c, "user"));
    return c.body(null, 204);
  });

  // 신고와 차단
  v1.post("/reports", async (c) => {
    await reports.report(sql, me(c), await body(c), now());
    return c.body(null, 204);
  });
  v1.get("/blocks", async (c) => c.json(await blocks.listBlocks(sql, me(c))));
  v1.put("/blocks/:user", async (c) => {
    await sql.begin((tx) => blocks.block(tx, me(c), id(c, "user"), now()));
    return c.body(null, 204);
  });
  v1.delete("/blocks/:user", async (c) => {
    await blocks.unblock(sql, me(c), id(c, "user"));
    return c.body(null, 204);
  });

  // 메인, 마이 페이지, 스토리
  const limit = (c: Context) => Number(c.req.query("limit") ?? 30);
  v1.get(
    "/feed",
    async (c) => c.json(await posts.feed(sql, me(c), now(), c.get("language"), limit(c))),
  );
  v1.get(
    "/people/:user",
    async (c) => c.json(await posts.person(sql, me(c), id(c, "user"), now(), c.get("language"))),
  );
  v1.get(
    "/people/:user/posts",
    async (c) =>
      c.json(
        await posts.postsOf(sql, me(c), id(c, "user"), now(), c.get("language"), limit(c)),
      ),
  );
  v1.get(
    "/me/portraits",
    async (c) => c.json(await posts.portraits(sql, me(c), now(), c.get("language"), limit(c))),
  );
  // 그림의 ID는 앱이 만들어 보낸다. 다시 보내도 하나만 남는다.
  v1.put("/people/:user/portraits/:post", async (c) => {
    const [friend, post] = [id(c, "user"), id(c, "post")];
    const drawing = await safeDrawing(c);
    await posts.addPortrait(sql, store, me(c), friend, post, drawing, now());
    return c.body(null, 204);
  });
  v1.get(
    "/stories",
    async (c) => c.json(await posts.stories(sql, me(c), now(), c.get("language"))),
  );
  v1.put("/stories/:post", async (c) => {
    const post = id(c, "post");
    const drawing = await safeDrawing(c);
    // 꾸미지 않는 앱도 있다. 그림을 읽을 때 폼을 이미 읽어 두어 다시 읽어도 된다.
    const { decorations } = await c.req.parseBody();
    const added = decorations === undefined ? [] : readDecorations(parsed(decorations));
    await posts.addStory(sql, store, me(c), post, drawing, added, now());
    return c.body(null, 204);
  });
  v1.put("/posts/:post/seen", async (c) => {
    await posts.markSeen(sql, me(c), id(c, "post"), now());
    return c.body(null, 204);
  });
  const postView = async (c: Context<Env>) =>
    c.json(await posts.post(sql, me(c), id(c, "post"), now(), c.get("language")));
  v1.get("/posts/:post", postView);
  v1.get("/posts/:post/image", async (c) => {
    const response = png(await store.get(await posts.imageKey(sql, me(c), id(c, "post"), now())));
    response.headers.set("Cache-Control", "private, max-age=86400, immutable");
    return response;
  });
  v1.put("/posts/:post/share", async (c) => {
    await posts.share(sql, me(c), id(c, "post"), (await body(c)).on, now());
    return await postView(c);
  });
  v1.put("/posts/:post/decorations", async (c) => {
    const decorations = readDecorations((await body(c)).decorations);
    await posts.decorate(sql, me(c), id(c, "post"), decorations, now());
    return c.body(null, 204);
  });
  v1.put("/posts/:post/highlight", async (c) => {
    await posts.highlight(sql, me(c), id(c, "post"), (await body(c)).on, now());
    return c.body(null, 204);
  });
  v1.put("/posts/:post/like", async (c) => {
    await posts.like(sql, me(c), id(c, "post"), true, now());
    return await postView(c);
  });
  v1.delete("/posts/:post/like", async (c) => {
    await posts.like(sql, me(c), id(c, "post"), false, now());
    return await postView(c);
  });
  // everywhere=1이면 그룹의 기록에서도 지운다.
  v1.delete("/posts/:post", async (c) => {
    const everywhere = c.req.query("everywhere") === "1";
    await posts.removePost(sql, store, me(c), id(c, "post"), everywhere, now());
    return c.body(null, 204);
  });
  v1.get(
    "/posts/:post/comments",
    async (c) => c.json(await posts.listComments(sql, me(c), id(c, "post"), now())),
  );
  v1.put("/posts/:post/comments/:comment", async (c) => {
    const { text } = await body(c);
    await posts.addComment(sql, me(c), id(c, "post"), id(c, "comment"), text, now());
    return c.body(null, 204);
  });
  v1.delete("/post-comments/:comment", async (c) => {
    await posts.removeComment(sql, me(c), id(c, "comment"));
    return c.body(null, 204);
  });

  v1.get("/notices", async (c) => c.json(await notices.listNotices(sql, c.get("language"), now())));
  v1.put("/notices/seen", async (c) => {
    await notices.seeNotices(sql, me(c), now());
    return c.body(null, 204);
  });

  // 제시어 검수 페이지. 로그인 대신 디스코드로 보낸 서명된 링크로 확인한다.
  const review = new Hono();
  if (deps.reviewer.page) review.use(cors({ origin: new URL(deps.reviewer.page).origin }));
  review.get("/", async (c) => {
    const auth = c.req.header("Authorization");
    return c.json(await gameReview.listReview(sql, deps.reviewer, auth, now()));
  });
  review.post("/", async (c) => {
    const auth = c.req.header("Authorization");
    const { decisions } = await body(c);
    return c.json(await gameReview.saveReview(sql, deps.reviewer, auth, decisions, now()));
  });

  review.get("/reports", async (c) => {
    const auth = c.req.header("Authorization");
    return c.json(await reports.listReports(sql, deps.reviewer, auth, now()));
  });
  review.get("/reports/:report/image", async (c) => {
    const auth = c.req.header("Authorization");
    const key = await reports.reportImage(sql, deps.reviewer, auth, id(c, "report"), now());
    return png(await store.get(key));
  });
  review.post("/reports/:report", async (c) => {
    const auth = c.req.header("Authorization");
    const { remove } = await body(c);
    await reports.settleReport(sql, store, deps.reviewer, auth, id(c, "report"), remove, now());
    return c.body(null, 204);
  });

  // pg_cron만 부르는 예약 작업.
  const internal = new Hono();
  internal.use(async (c, next) => {
    if (!deps.cronSecret || c.req.header("x-cron-secret") !== deps.cronSecret) throw notFound();
    await next();
  });
  internal.post("/open-rounds", async (c) => {
    const due = await sql<{ id: string }[]>`select id from groups where next_open_at <= ${now()}`;
    let opened = 0;
    for (const group of due) {
      try {
        if (await sql.begin((tx) => openRoundIfDue(tx, group.id, now(), random))) opened++;
      } catch (e) {
        // 한 그룹의 실패가 다른 그룹을 막지 않게 한다. 다음 주기에 다시 시도된다.
        console.error("round open failed", group.id, e);
      }
    }
    return c.json({ opened });
  });
  internal.post("/send-pushes", async (c) => {
    const count = await pushes.sendPushes(sql, deps.push, now());
    await pushes.checkReceipts(sql, deps.push, now());
    return c.json(count);
  });
  internal.post("/run-games", async (c) => {
    const count = await games.runGames(sql, now(), random);
    // 함수의 실행 시간 안에 끝나도록 LLM 일은 한 번에 하나만 한다.
    const worked = await runNextJob(sql, store, deps.gameAi, now);
    const asked = await gameReview.askForReview(sql, deps.reviewer, now());
    return c.json({ ...count, worked, asked });
  });
  internal.post("/stock-game-prompts", async (c) => {
    const queued = await stockPrompts(sql, now());
    const asked = await gameReview.askForReview(sql, deps.reviewer, now());
    return c.json({ queued, asked });
  });
  internal.post("/announce-reports", async (c) => {
    return c.json({ announced: await reports.announceReports(sql, deps.reviewer, now()) });
  });
  internal.post("/erase-accounts", async (c) => {
    return c.json({ erased: await accounts.eraseAccounts(sql, store, deps.deleteLogin, now()) });
  });
  internal.post("/clear-stories", async (c) => {
    return c.json({ cleared: await posts.clearStories(sql, store, now()) });
  });
  internal.post("/generate-prompts", async (c) => {
    const week = await generateWeek(sql, deps.askLlm, now());
    return c.json({ created: week.length });
  });

  const app = new Hono().basePath("/api");
  app.get("/health", (c) => c.json({ status: "ok" }));
  app.route("/v1", v1);
  app.route("/review", review);
  app.route("/internal", internal);
  app.notFound(() => {
    throw notFound();
  });
  app.onError((e, c) => {
    const known = e instanceof DomainError
      ? e
      : new DomainError(500, "INTERNAL_ERROR", ERRORS.INTERNAL);
    if (known !== e) console.error(e);
    return c.json(
      { error: { code: known.code, message: known.texts[languageHeader(c) ?? "ko"] } },
      known.status as ContentfulStatusCode,
    );
  });
  return app;
}
