// 새 게임에서 누가 무엇을 볼 수 있는가. 끝나기 전에는 작성자, 득표수, 남의 역할과 힌트를 담지 않는다.
import type { Db } from "../db.ts";
import {
  aiAvailable,
  DRAW_SECONDS,
  drawMsLeft,
  MIN_PLAYERS,
  type Mode,
  MODES,
  tallyBattle,
} from "../domain/games.ts";
import { localDate, localHour, upcomingOpening } from "../domain/schedule.ts";
import { inLanguage } from "../domain/versions.ts";
import { conflict, invalid, notFound } from "../errors.ts";
import { ERRORS, type Language, type Texts } from "../i18n.ts";
import { activeMemberIds, getMember, requireMember } from "./access.ts";
import { listBlocked } from "./blocks.ts";
import {
  getSession,
  judgeKey,
  type Player,
  playersOf,
  type Session,
  submissionsOf,
  votesOf,
} from "./games.ts";
import { reportedByMe } from "./hidden.ts";
import { people } from "./viewing.ts";

const isClosed = (s: Session) => s.status === "COMPLETED" || s.status === "INCOMPLETE";
const drawingUrl = (sessionId: string, submissionId: string) =>
  `/api/v1/games/${sessionId}/drawings/${submissionId}`;

/** 그룹 멤버. 끝난 게임은 끝나기 전에 들어왔거나 직접 참가한 멤버만 본다. */
async function requireViewer(db: Db, session: Session, userId: string) {
  await requireMember(db, session.group_id, userId);
  if (!session.closed_at) return;
  const member = (await getMember(db, session.group_id, userId))!;
  if (member.joined_at <= session.closed_at) return;
  if (!(await playersOf(db, session.id)).some((p) => p.user_id === userId)) throw notFound();
}

/** 지금 이 사람이 할 일. */
function todo(session: Session, me: Player | undefined, voted: boolean) {
  if (me?.status === "ACTIVE" && session.status === "OPEN") return "DRAW";
  if (session.status === "VOTING" && me?.status === "SUBMITTED" && !voted) return "VOTE";
  return null;
}

/** 오늘의 게임. 아직 열리지 않았으면 왜 그런지 알려 준다. */
export async function todayGames(db: Db, userId: string, groupId: string, now: Date) {
  await requireMember(db, groupId, userId);
  const [group] = await db<{ games: Mode[]; ai_judge: boolean; time_zone: string }[]>`
    select games, ai_judge, time_zone from groups where id = ${groupId}`;
  const members = (await activeMemberIds(db, groupId)).length;
  // 자정에 시작한 마지막 그리기를 기다리는 어제 챌린지도 끝날 때까지 보여 준다.
  const sessions = await db<Session[]>`
    select *, round_date::text as round_date from game_sessions
    where group_id = ${groupId} and (round_date = ${
    localDate(now, group.time_zone)
  } or status in ('OPEN', 'VOTING'))
    order by opened_at`;
  const hour = localHour(now, group.time_zone);
  const games = [];
  for (const mode of MODES) {
    const session = sessions.find((s) => s.mode === mode);
    if (!session && !group.games.includes(mode)) continue;
    if (!session) {
      const reason = members < MIN_PLAYERS[mode]
        ? "NEED_MEMBERS"
        : hour < 9
        ? "BEFORE_OPEN"
        : hour >= 18
        ? "TOMORROW"
        : "PREPARING";
      games.push({ mode, reason, session: null });
      continue;
    }
    const players = await playersOf(db, session.id);
    const me = players.find((p) => p.user_id === userId);
    const [voted] = await db`select 1 from game_votes where voter_id = ${me?.id ?? null}`;
    games.push({
      mode,
      reason: null,
      session: {
        session_id: session.id,
        status: session.status,
        todo: todo(session, me, Boolean(voted)),
        done: players.filter((p) => p.status === "SUBMITTED").length,
        players: players.length,
        next_at: session.status === "OPEN" ? session.submit_deadline : session.vote_deadline,
      },
    });
  }
  return {
    enabled: group.games,
    ai_judge: group.ai_judge,
    ai_available: aiAvailable(group.time_zone),
    min_players: MIN_PLAYERS,
    /** 다음에 게임이 열리는 시각. 앱이 각자의 시계로 보여 준다. */
    opens_at: upcomingOpening(now, group.time_zone),
    games,
  };
}

/** 홈 화면에 보여 줄, 이 그룹에서 내가 할 게임의 수. */
export async function gamesToDo(db: Db, userId: string, groupId: string): Promise<number> {
  const [{ count }] = await db<{ count: number }[]>`
    select count(*)::int as count from game_players p join game_sessions s on s.id = p.session_id
    where s.group_id = ${groupId} and p.user_id = ${userId} and (
      (s.status = 'OPEN' and p.status = 'ACTIVE')
      or (s.status = 'VOTING' and p.status = 'SUBMITTED'
        and not exists (select 1 from game_votes v where v.voter_id = p.id)))`;
  return count;
}

export async function gameHistory(
  db: Db,
  userId: string,
  groupId: string,
  language: Language,
) {
  const member = await requireMember(db, groupId, userId);
  const rows = await db<Session[]>`
    select s.*, s.round_date::text as round_date from game_sessions s
    where s.group_id = ${groupId} and s.closed_at is not null
      and (s.closed_at >= ${member.joined_at} or exists (
        select 1 from game_players p where p.session_id = s.id and p.user_id = ${userId}))
    order by s.round_date desc, s.closed_at desc limit 90`;
  return rows.map((s) => ({
    session_id: s.id,
    mode: s.mode,
    round_date: s.round_date,
    keyword: inLanguage({ keyword: s.keyword }, s.versions, language).keyword,
    status: s.status,
    liar_caught: s.liar_caught,
  }));
}

export async function gameView(
  db: Db,
  userId: string,
  sessionId: string,
  now: Date,
  language: Language,
) {
  const session = await getSession(db, sessionId);
  await requireViewer(db, session, userId);
  const closed = isClosed(session);
  const players = await playersOf(db, sessionId);
  const who = await people(db, players.map((p) => p.user_id), language);
  const { category, keyword, liar_hint } = session;
  const prompt = inLanguage({ category, keyword, liar_hint }, session.versions, language);
  const me = players.find((p) => p.user_id === userId);
  const liarGame = session.mode === "LIAR";
  const knowsKeyword = closed || !liarGame || me?.role === "CITIZEN";
  const drawings = await submissionsOf(db, sessionId);
  const mine = drawings.find((d) => d.user_id === userId);

  let canvas = null;
  if (session.mode === "CHALLENGE" && !closed && me) {
    // 내 차례에는 앞 사람까지, 낸 뒤에는 내 것까지만 보인다. 완성작은 끝날 때 함께 본다.
    const seen = me.status === "ACTIVE" ? me.position - 1 : mine ? me.position : 0;
    canvas = drawings.filter((d) => d.position <= seen).flatMap((d) => d.strokes!);
  }

  let ballot = null;
  if (session.status === "VOTING") {
    const [vote] = await db<{ submission_id: string }[]>`
      select submission_id from game_votes where voter_id = ${me?.id ?? null}`;
    // 순서는 사람마다 다르고, 한 사람에게는 늘 같다.
    const order = await db<{ id: string }[]>`
      select s.id from game_submissions s join game_players p on p.id = s.player_id
      where p.session_id = ${sessionId} order by md5(s.id::text || ${userId})`;
    ballot = {
      candidates: order.map(({ id }) => ({
        id,
        drawing_url: drawingUrl(sessionId, id),
        mine: id === mine?.id,
      })),
      voted_for: vote?.submission_id ?? null,
      voted: (await votesOf(db, sessionId)).length,
      voters: drawings.length,
    };
  }

  const feedback = await db<{ kind: string; value: string }[]>`
    select kind, value from game_feedback where session_id = ${sessionId} and user_id = ${userId}
      and kind <> 'REPORT'
    union all select 'REPORT', r.target_id::text from reports r
    where r.reporter_id = ${userId} and r.kind = 'GAME' and r.target_id in (
      select s.id from game_submissions s join game_players p on p.id = s.player_id
      where p.session_id = ${sessionId})`;
  return {
    session_id: session.id,
    group_id: session.group_id,
    mode: session.mode,
    round_date: session.round_date,
    status: session.status,
    category: prompt.category,
    keyword: knowsKeyword ? prompt.keyword : null,
    liar_hint: closed || me?.role === "LIAR" ? prompt.liar_hint : null,
    opened_at: session.opened_at,
    submit_deadline: session.submit_deadline,
    vote_deadline: session.vote_deadline,
    draw_seconds: DRAW_SECONDS[session.mode],
    ai_judge: session.ai_judge,
    me: me
      ? {
        role: me.role,
        status: me.status,
        turn_deadline: me.turn_deadline,
        started: me.started_at !== null,
        draw_ms_left: me.started_at ? drawMsLeft(session.mode, me.started_at, now) : null,
        drawing_url: mine?.image_key ? drawingUrl(sessionId, mine.id) : null,
      }
      : null,
    players: players.map((p) => ({ ...who.get(p.user_id)!, status: p.status })),
    canvas,
    ballot,
    result: closed ? await resultOf(db, session, userId, drawings, who, language) : null,
    feedback: [...feedback],
  };
}

async function resultOf(
  db: Db,
  session: Session,
  userId: string,
  drawings: Awaited<ReturnType<typeof submissionsOf>>,
  who: Awaited<ReturnType<typeof people>>,
  language: Language,
) {
  const [review] = await db<
    { submission_id: string; score: number; comment: string; comments: Partial<Texts> }[]
  >`
    select submission_id, score, comment, comments from game_ai_reviews where session_id = ${session.id}`;
  const [job] = await db<{ status: string; last_error: string | null }[]>`
    select status, last_error from ai_jobs where job_key = ${judgeKey(session.id)}`;
  const { scores, winners, friendsChoice } = tallyBattle(
    drawings.map((d) => d.id),
    await votesOf(db, session.id),
    review?.submission_id ?? null,
  );
  const blocked = await listBlocked(db, userId);
  const reported = new Set(
    (await db<{ target_id: string }[]>`${reportedByMe(db, userId, "GAME")}`).map((r) =>
      r.target_id
    ),
  );
  const isHidden = (d: { id: string; user_id: string }) =>
    blocked.has(d.user_id) || reported.has(d.id);
  const isBattle = session.mode === "BATTLE";
  return {
    entries: drawings.map((d) => ({
      id: d.id,
      ...who.get(d.user_id)!,
      role: d.role,
      drawing_url: d.image_key && !isHidden(d) ? drawingUrl(session.id, d.id) : null,
      strokes: isHidden(d) ? [] : d.strokes,
      /** 보는 사람이 신고하거나 차단해서 가렸다. 이름과 점수는 게임의 결과라 그대로 둔다. */
      hidden: isHidden(d),
      mine: d.user_id === userId,
      ...scores.get(d.id)!,
      winner: isBattle && winners.includes(d.id),
      friends_choice: isBattle && friendsChoice.includes(d.id),
      ai_pick: review?.submission_id === d.id,
    })),
    liar_caught: session.liar_caught,
    ai: job
      ? {
        // WAITING: 보는 중 / DONE / NO_CONSENT: 동의하지 않은 그림이 있음 / RESTING: 실패
        state: review
          ? "DONE"
          : job.status === "PENDING" || job.status === "RUNNING"
          ? "WAITING"
          : job.last_error === "NO_CONSENT"
          ? "NO_CONSENT"
          : "RESTING",
        score: review?.score ?? null,
        comment: review?.comments[language] ?? review?.comments.en ?? review?.comment ?? null,
      }
      : null,
  };
}

/** 그림을 볼 권한을 확인하고 저장소 키를 돌려준다. */
export async function gameDrawingKey(db: Db, userId: string, sessionId: string, id: string) {
  const session = await getSession(db, sessionId);
  await requireViewer(db, session, userId);
  const drawing = (await submissionsOf(db, sessionId)).find((d) => d.id === id);
  const visible = session.status !== "OPEN" || drawing?.user_id === userId;
  if (!drawing?.image_key || !visible) throw notFound();
  return drawing.image_key;
}

/** 볼 수 있는 게임 그림을 그린 사람. 투표 중에도 신고할 수 있지만 누가 그렸는지는 알려 주지 않는다. */
export async function requireGameDrawing(db: Db, userId: string, id: string): Promise<string> {
  const [drawing] = await db<{ user_id: string; session_id: string }[]>`
    select p.user_id, p.session_id from game_submissions s join game_players p on p.id = s.player_id
    where s.id = ${id} and s.content_hash <> ''`;
  if (!drawing) throw notFound();
  const session = await getSession(db, drawing.session_id);
  await requireViewer(db, session, userId);
  if (session.status === "OPEN") throw conflict("GAME_NOT_FINISHED", ERRORS.GAME_NOT_FINISHED);
  return drawing.user_id;
}

const FEEDBACK: Record<string, string[]> = {
  SHARE: ["MINE", "WINNER", "FINAL", "REVEAL"],
  AI: ["AGREE", "DISAGREE"],
  HINT: ["TOO_EASY", "GOOD", "TOO_HARD"],
};

/** 끝난 뒤에만 남긴다. 신고는 reports.ts가 맡는다. */
export async function addFeedback(
  db: Db,
  userId: string,
  sessionId: string,
  kind: unknown,
  value: unknown,
  now: Date,
) {
  const session = await getSession(db, sessionId);
  await requireViewer(db, session, userId);
  const allowed = FEEDBACK[String(kind)];
  if (!allowed?.includes(String(value))) throw invalid(ERRORS.BAD_REQUEST);
  if (!isClosed(session)) {
    throw conflict("GAME_NOT_FINISHED", ERRORS.GAME_NOT_FINISHED);
  }
  await db`
    insert into game_feedback (session_id, user_id, kind, value, created_at)
    values (${sessionId}, ${userId}, ${String(kind)}, ${String(value)}, ${now})
    on conflict do nothing`;
}
