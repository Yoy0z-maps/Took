// 그림 대결, 4초 챌린지, 라이어 게임의 진행. 상태는 모두 그룹 행을 잠근 채 바꾼다.
import type { Db, Group, Sql } from "../db.ts";
import type { Drawing } from "../domain/drawing.ts";
import {
  aiAvailable,
  deadlines,
  drawMsLeft,
  liarCaught,
  type Mode,
  MODES,
  type Stroke,
  submitBy,
  turnDeadline,
} from "../domain/games.ts";
import { assignOrder } from "../domain/relay.ts";
import type { Versions } from "../domain/versions.ts";
import { conflict, invalid, notFound } from "../errors.ts";
import { ERRORS, fill, join, MODE_NAMES, PUSH } from "../i18n.ts";
import { sha256 } from "../hash.ts";
import type { DrawingStore } from "../storage.ts";
import { activeMemberIds, lockGroup, requireMember } from "./access.ts";
import { requireOwner } from "./groups.ts";
import { notify } from "./rounds.ts";

export interface Session {
  id: string;
  group_id: string;
  mode: Mode;
  round_date: string;
  category: string;
  keyword: string;
  liar_hint: string | null;
  versions: Versions;
  ai_judge: boolean;
  status: "OPEN" | "VOTING" | "COMPLETED" | "INCOMPLETE";
  opened_at: Date;
  submit_deadline: Date;
  vote_deadline: Date | null;
  closed_at: Date | null;
  liar_caught: boolean | null;
}
export interface Player {
  id: string;
  session_id: string;
  user_id: string;
  role: "ARTIST" | "CITIZEN" | "LIAR";
  position: number;
  status: "WAITING" | "ACTIVE" | "SUBMITTED" | "SKIPPED";
  turn_deadline: Date | null;
  started_at: Date | null;
  submit_by: Date | null;
}
export interface GameSubmission {
  id: string;
  player_id: string;
  image_key: string | null;
  strokes: Stroke[] | null;
  content_hash: string;
}

export async function getSession(db: Db, sessionId: string): Promise<Session> {
  const [session] = await db<Session[]>`
    select *, round_date::text as round_date from game_sessions where id = ${sessionId}`;
  if (!session) throw notFound();
  return session;
}

export const playersOf = (db: Db, sessionId: string) =>
  db<Player[]>`select * from game_players where session_id = ${sessionId} order by position`;

export const submissionsOf = (db: Db, sessionId: string) =>
  db<(GameSubmission & { user_id: string; role: Player["role"]; position: number })[]>`
    select s.*, p.user_id, p.role, p.position from game_submissions s
    join game_players p on p.id = s.player_id
    where p.session_id = ${sessionId} order by p.position`;

export const votesOf = async (db: Db, sessionId: string): Promise<string[]> =>
  (await db<{ submission_id: string }[]>`
    select submission_id from game_votes where session_id = ${sessionId}`)
    .map((v) => v.submission_id);

export const judgeKey = (sessionId: string) => `judge:${sessionId}`;

export async function setGames(
  db: Db,
  userId: string,
  groupId: string,
  games: unknown,
  aiJudge: unknown,
) {
  const group = await lockGroup(db, groupId);
  await requireOwner(db, group, userId);
  if (
    !Array.isArray(games) || !games.every((g) => MODES.includes(g)) || typeof aiJudge !== "boolean"
  ) throw invalid(ERRORS.BAD_GAME_SETTINGS);
  await db`
    update groups set games = ${MODES.filter((m) => games.includes(m))}, ai_judge = ${aiJudge}
    where id = ${groupId}`;
}

/** 이 그룹에서 지금 열 게임을 모두 연다. 여러 개가 열려도 알림은 하나만 보낸다. */
export async function openGames(db: Db, groupId: string, now: Date, random: () => number) {
  const group: Group & { ai_judge: boolean } = await lockGroup(db, groupId) as never;
  const due = await db<{ mode: Mode; round_date: string }[]>`
    select mode, round_date::text as round_date from games_to_open(${now})
    where group_id = ${groupId}`;
  const members = await activeMemberIds(db, groupId);
  const opened: Mode[] = [];
  for (const mode of MODES) {
    const day = due.find((d) => d.mode === mode)?.round_date;
    if (!day) continue;
    const { submit, vote } = deadlines(mode, day, group.time_zone);
    const [session] = await db<{ id: string }[]>`
      insert into game_sessions (group_id, mode, round_date, prompt_id, category, keyword,
        liar_hint, versions, ai_judge, opened_at, submit_deadline, vote_deadline)
      select ${groupId}, ${mode}, ${day}, id, category, keyword, liar_hint, versions,
        ${
      group.ai_judge && mode !== "LIAR" && aiAvailable(group.time_zone)
    }, ${now}, ${submit}, ${vote}
      from unused_game_prompts(${groupId}, ${mode}, ${now}) order by random() limit 1
      returning id`;
    if (!session) continue;
    const order = assignOrder(members, new Set<string>(), random);
    const liar = mode === "LIAR" ? Math.floor(random() * order.length) : -1;
    await db`insert into game_players ${
      db(order.map((user_id, i) => ({
        session_id: session.id,
        user_id,
        role: mode !== "LIAR" ? "ARTIST" : i === liar ? "LIAR" : "CITIZEN",
        position: i + 1,
        status: mode === "CHALLENGE" ? "WAITING" : "ACTIVE",
      })))
    }`;
    opened.push(mode);
    if (mode === "CHALLENGE") await nextTurn(db, await getSession(db, session.id), now);
  }
  if (opened.length) {
    const games = join(opened.map((m) => MODE_NAMES[m]));
    for (const userId of members) {
      await notify(db, {
        key: `games:${groupId}:${opened.join("+")}:${due[0].round_date}:${userId}`,
        kind: "GAMES_OPENED",
        to: userId,
        body: fill(PUSH.GAMES_OPENED, { games }),
        data: { group_id: groupId },
      }, now);
    }
  }
  return opened.length;
}

/** 4초 챌린지의 다음 사람을 부른다. 남은 사람이 없으면 false. */
async function nextTurn(db: Db, session: Session, now: Date): Promise<boolean> {
  const [player] = await db<Player[]>`
    update game_players set status = 'ACTIVE',
      turn_deadline = ${turnDeadline(now, session.submit_deadline)}
    where id = (select id from game_players where session_id = ${session.id}
      and status = 'WAITING' order by position limit 1)
    returning *`;
  if (!player) return false;
  await notify(db, {
    key: `game-turn:${player.id}`,
    kind: "GAME_TURN",
    to: player.user_id,
    body: PUSH.GAME_TURN,
    data: { group_id: session.group_id, player_id: player.id },
  }, now);
  return true;
}

/** 시간이 지난 사람을 건너뛰고, 갈 수 있는 다음 단계까지 넘긴다. 여러 번 불러도 결과가 같다. */
export async function advance(db: Db, sessionId: string, now: Date) {
  const session = await getSession(db, sessionId);
  if (session.status === "OPEN") {
    const over = session.submit_deadline <= now;
    // 이미 그리기 시작한 사람의 그림은 submit_by까지 기다려 준다.
    await db`
      update game_players set status = 'SKIPPED'
      where session_id = ${sessionId} and (
        (status = 'ACTIVE' and coalesce(submit_by, turn_deadline, ${session.submit_deadline}) <= ${now})
        or (status = 'WAITING' and ${over}))`;
    const players = await playersOf(db, sessionId);
    if (players.some((p) => p.status === "ACTIVE")) return;
    if (session.mode === "CHALLENGE" && (await nextTurn(db, session, now))) return;
    await finishDrawing(db, session, players, now);
  } else if (session.status === "VOTING") {
    if (session.vote_deadline! <= now || (await everyoneVoted(db, session))) {
      await closeVoting(db, session, now);
    }
  }
}

async function finishDrawing(db: Db, session: Session, players: Player[], now: Date) {
  const done = players.filter((p) => p.status === "SUBMITTED");
  if (session.mode === "CHALLENGE") {
    if (done.length) await requestReview(db, session, done, now);
    return await close(db, session, done.length > 0, now);
  }
  const enough = session.mode === "BATTLE"
    ? done.length >= 2
    : done.length >= 4 && done.some((p) => p.role === "LIAR");
  if (!enough) return await close(db, session, false, now);
  await db`update game_sessions set status = 'VOTING' where id = ${session.id}`;
  if (session.mode === "BATTLE") await requestReview(db, session, done, now);
  for (const player of done) {
    await notify(db, {
      key: `game-vote:${player.id}`,
      kind: "GAME_VOTE",
      to: player.user_id,
      body: session.mode === "LIAR" ? PUSH.VOTE_LIAR : PUSH.VOTE_BATTLE,
      data: { group_id: session.group_id, session_id: session.id },
    }, now);
  }
}

/** 그림을 낸 사람이 모두 동의했을 때만 툭AI를 부른다. 일부만 평가하면 불공평하다. */
async function requestReview(db: Db, session: Session, done: Player[], now: Date) {
  if (!session.ai_judge) return;
  const allowed = await everyoneAgreed(db, done.map((p) => p.user_id));
  await db`
    insert into ai_jobs (job_key, status, next_attempt_at, updated_at, last_error)
    values (${judgeKey(session.id)}, ${allowed ? "PENDING" : "SKIPPED"}, ${now}, ${now},
      ${allowed ? null : "NO_CONSENT"})
    on conflict do nothing`;
}

export async function everyoneAgreed(db: Db, userIds: string[]): Promise<boolean> {
  const rows = await db`select 1 from profiles where id in ${db(userIds)} and not ai_consent`;
  return rows.length === 0;
}

/** 나간 사람의 표는 기다리지 않는다. 툭AI가 아직 고르는 중이면 기다린다. */
async function everyoneVoted(db: Db, session: Session): Promise<boolean> {
  const [{ waiting }] = await db<{ waiting: boolean }[]>`
    select exists (
      select 1 from game_players p
      join group_members m on m.group_id = ${session.group_id} and m.user_id = p.user_id
        and m.left_at is null
      where p.session_id = ${session.id} and p.status = 'SUBMITTED'
        and not exists (select 1 from game_votes v where v.voter_id = p.id)
    ) or exists (
      select 1 from ai_jobs where job_key = ${judgeKey(session.id)}
        and status in ('PENDING', 'RUNNING')
    ) as waiting`;
  return !waiting;
}

async function closeVoting(db: Db, session: Session, now: Date) {
  if (session.mode === "BATTLE") {
    // 결과가 나간 뒤에는 늦게 온 툭AI의 답을 받지 않는다.
    await db`
      update ai_jobs set status = 'FAILED', last_error = 'LATE', updated_at = ${now}
      where job_key = ${judgeKey(session.id)} and status in ('PENDING', 'RUNNING')`;
    return await close(db, session, true, now);
  }
  const liar = (await submissionsOf(db, session.id)).find((s) => s.role === "LIAR")!;
  const caught = liarCaught(await votesOf(db, session.id), liar.id);
  await close(db, session, caught !== null, now, caught);
}

async function close(
  db: Db,
  session: Session,
  completed: boolean,
  now: Date,
  caught: boolean | null = null,
) {
  await db`
    update game_sessions set status = ${completed ? "COMPLETED" : "INCOMPLETE"},
      closed_at = ${now}, liar_caught = ${caught}
    where id = ${session.id}`;
  await db`select post_drawings(null, ${session.id})`;
  if (!completed) return;
  for (const userId of await activeMemberIds(db, session.group_id)) {
    await notify(db, {
      key: `game-done:${session.id}:${userId}`,
      kind: "GAME_CLOSED",
      to: userId,
      body: PUSH[`CLOSED_${session.mode}`],
      data: { group_id: session.group_id },
    }, now);
  }
}

/** 잠금을 얻은 뒤의 세션과 내 참가 정보. */
async function lockMine(db: Db, userId: string, sessionId: string) {
  const { group_id } = await getSession(db, sessionId);
  await requireMember(db, group_id, userId);
  await lockGroup(db, group_id);
  await requireMember(db, group_id, userId);
  const session = await getSession(db, sessionId);
  const player = (await playersOf(db, sessionId)).find((p) => p.user_id === userId);
  if (!player) throw conflict("NOT_A_PLAYER", ERRORS.NOT_A_PLAYER);
  return { session, player };
}

function requireActive(session: Session, player: Player, now: Date) {
  if (player.status === "SUBMITTED") throw conflict("ALREADY_SUBMITTED", ERRORS.DRAWING_SUBMITTED);
  const until = player.submit_by ?? player.turn_deadline ?? session.submit_deadline;
  if (player.status === "SKIPPED" || session.status !== "OPEN" || until <= now) {
    throw conflict("TIME_OVER", ERRORS.TIME_OVER);
  }
  if (player.status === "WAITING") throw conflict("TURN_NOT_ACTIVE", ERRORS.NOT_YOUR_TURN_YET);
}

/** 한 번뿐인 그리기를 시작한다. 다시 부르면 처음 시작한 시각에서 남은 시간을 돌려준다. */
export async function start(db: Db, userId: string, sessionId: string, now: Date) {
  const { session, player } = await lockMine(db, userId, sessionId);
  requireActive(session, player, now);
  const startedAt = player.started_at ?? now;
  const until = submitBy(session.mode, startedAt);
  await db`
    update game_players set started_at = ${startedAt}, submit_by = ${until}
    where id = ${player.id}`;
  return { draw_ms_left: drawMsLeft(session.mode, startedAt, now), submit_by: until };
}

/** 거른 그림 대신 처음부터 다시 그릴 수 있게, 시작하기 전으로 되돌린다. */
export async function startOver(db: Db, userId: string, sessionId: string, now: Date) {
  const { session, player } = await lockMine(db, userId, sessionId);
  requireActive(session, player, now);
  await db`
    update game_players set started_at = null, submit_by = null where id = ${player.id}`;
}

export async function submitGame(
  db: Db,
  store: DrawingStore,
  userId: string,
  sessionId: string,
  content: Drawing | Stroke[],
  now: Date,
) {
  const strokes = Array.isArray(content) ? content : null;
  const png = Array.isArray(content) ? null : content.original;
  const hash = await sha256(png ?? new TextEncoder().encode(JSON.stringify(strokes)));
  const { session, player } = await lockMine(db, userId, sessionId);
  const [previous] = await db<GameSubmission[]>`
    select * from game_submissions where player_id = ${player.id}`;
  if (previous?.content_hash === hash) return; // 같은 그림을 다시 보냈다.
  requireActive(session, player, now);
  if (!player.started_at) throw conflict("NOT_STARTED", ERRORS.NOT_STARTED);
  if ((session.mode === "CHALLENGE") !== (strokes !== null)) {
    throw invalid(ERRORS.BAD_STROKES);
  }
  // 파일 이름에도 작성자를 알 수 있는 값을 넣지 않는다.
  const id = crypto.randomUUID();
  const imageKey = png ? `games/${sessionId}/${id}.png` : null;
  if (png) await store.put(imageKey!, png);
  await db`
    insert into game_submissions (id, player_id, image_key, strokes, content_hash, created_at)
    values (${id}, ${player.id}, ${imageKey}, ${strokes && db.json(strokes as never)}, ${hash},
      ${now})`;
  await db`update game_players set status = 'SUBMITTED' where id = ${player.id}`;
  await advance(db, sessionId, now);
}

/** 오늘은 이 게임을 쉰다. 아무것도 그리지 못하고 시간이 끝났을 때도 앱이 부른다. */
export async function skip(db: Db, userId: string, sessionId: string, now: Date) {
  const { session, player } = await lockMine(db, userId, sessionId);
  if (player.status === "SKIPPED") return;
  if (session.status !== "OPEN" || player.status === "SUBMITTED") {
    throw conflict("NOTHING_TO_SKIP", ERRORS.CANNOT_REST);
  }
  await db`update game_players set status = 'SKIPPED' where id = ${player.id}`;
  await advance(db, sessionId, now);
}

export async function vote(
  db: Db,
  userId: string,
  sessionId: string,
  candidate: string,
  now: Date,
) {
  const { session, player } = await lockMine(db, userId, sessionId);
  const [previous] = await db<{ submission_id: string }[]>`
    select submission_id from game_votes where voter_id = ${player.id}`;
  if (previous?.submission_id === candidate) return;
  if (previous) throw conflict("ALREADY_VOTED", ERRORS.ALREADY_VOTED);
  if (session.status !== "VOTING" || session.vote_deadline! <= now) {
    throw conflict("VOTING_CLOSED", ERRORS.VOTING_CLOSED);
  }
  if (player.status !== "SUBMITTED") {
    throw conflict("VOTER_NOT_ELIGIBLE", ERRORS.VOTER_NOT_ELIGIBLE);
  }
  const chosen = (await submissionsOf(db, sessionId)).find((s) => s.id === candidate);
  if (!chosen) throw notFound();
  if (chosen.player_id === player.id) {
    throw conflict("CANNOT_VOTE_SELF", ERRORS.CANNOT_VOTE_SELF);
  }
  await db`
    insert into game_votes (session_id, voter_id, submission_id, created_at)
    values (${sessionId}, ${player.id}, ${candidate}, ${now})`;
  await advance(db, sessionId, now);
}

/** 그룹을 나간 사람을 진행 중인 게임에서 뺀다. 이미 낸 그림은 그대로 둔다. */
export async function leaveGames(db: Db, groupId: string, userId: string, now: Date) {
  const sessions = await db<{ id: string }[]>`
    select id from game_sessions where group_id = ${groupId} and status in ('OPEN', 'VOTING')`;
  for (const { id } of sessions) {
    await db`
      update game_players set status = 'SKIPPED'
      where session_id = ${id} and user_id = ${userId} and status in ('WAITING', 'ACTIVE')`;
    await advance(db, id, now);
  }
}

/** 예약 작업: 열 게임을 열고, 시간이 된 게임을 넘긴다. */
export async function runGames(sql: Sql, now: Date, random: () => number) {
  const count = { opened: 0, advanced: 0 };
  // 한 그룹의 실패가 다른 그룹을 막지 않게 한다. 다음 주기에 다시 시도된다.
  const attempt = async (id: string, work: (tx: Db) => Promise<unknown>) => {
    try {
      await sql.begin(work);
    } catch (e) {
      console.error("game run failed", id, e);
    }
  };
  const groups = await sql<{ group_id: string }[]>`
    select distinct group_id from games_to_open(${now})`;
  for (const { group_id } of groups) {
    await attempt(group_id, async (tx) => {
      count.opened += await openGames(tx, group_id, now, random);
    });
  }
  const due = await sql<{ session_id: string; group_id: string }[]>`
    select * from game_sessions_due(${now})`;
  for (const { session_id, group_id } of due) {
    await attempt(session_id, async (tx) => {
      await lockGroup(tx, group_id);
      await advance(tx, session_id, now);
      count.advanced++;
    });
  }
  return count;
}
