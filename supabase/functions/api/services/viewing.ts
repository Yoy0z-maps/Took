// 누가 무엇을 볼 수 있는가. 진행 상황, 위젯, 결과, 그림 권한을 한곳에서 정한다.
import type { Db, Group, Round, Submission, Turn } from "../db.ts";
import { dayCount } from "../domain/schedule.ts";
import { promptOf, type Versions } from "../domain/versions.ts";
import { conflict, notFound } from "../errors.ts";
import { ERASED, ERRORS, GONE_NAME, HIDDEN, type Language } from "../i18n.ts";
import { getMember, requireMember } from "./access.ts";
import { blockedByMe, blockedEitherWay, hasBlocked } from "./blocks.ts";
import { gamesToDo } from "./gameViews.ts";
import { reportedByMe } from "./hidden.ts";
import { currentRound, getSubmission, turnsOf } from "./rounds.ts";
import { nudgeableAt } from "./turns.ts";

/**
 * PROMPT: 내가 첫 번째이고 아직 안 했다 / MY_TURN: 내 차례 / LATEST_DRAWING: 남의 차례, 흐린 그림
 * WAITING: 남의 차례인데 그림이 없다 / COMPLETED: 완성, 다음 제시어 대기 / IDLE: 완성한 적이 없다
 */
type WidgetState = "PROMPT" | "MY_TURN" | "LATEST_DRAWING" | "WAITING" | "COMPLETED" | "IDLE";

const drawingUrl = (turnId: string, blurred = false) =>
  `/api/v1/drawings/${turnId}${blurred ? "/blurred" : ""}`;

export interface Person {
  user_id: string;
  nickname: string;
  avatar_id: string | null;
}

/** 탈퇴한 사람은 보는 사람의 언어로 부른다. */
export async function people(
  db: Db,
  userIds: string[],
  language: Language,
): Promise<Map<string, Person>> {
  const rows = await db<(Person & { gone: boolean })[]>`
    select id as user_id, nickname, avatar_id, deleted_at is not null as gone
    from profiles where id in ${db(userIds)}`;
  return new Map(rows.map(({ gone, ...r }) => [
    r.user_id,
    gone ? { ...r, nickname: GONE_NAME[language] } : r,
  ]));
}

async function latestDrawing(db: Db, roundId: string): Promise<Turn | null> {
  const [turn] = await db<Turn[]>`
    select t.* from turns t join submissions s on s.turn_id = t.id
    where t.round_id = ${roundId} and s.kind = 'DRAWING' order by t.position desc limit 1`;
  return turn ?? null;
}

/** notify와 on_home은 보는 사람이 이 그룹에 정해 둔 것이다. */
export async function groupDetail(db: Db, userId: string, groupId: string, now: Date) {
  const [group] = await db<Group[]>`select * from groups where id = ${groupId}`;
  const members = await db<(Person & { notify: boolean; on_home: boolean })[]>`
    select m.user_id, p.nickname, p.avatar_id, m.notify, m.on_home
    from group_members m join profiles p on p.id = m.user_id
    where m.group_id = ${groupId} and m.left_at is null order by m.joined_at`;
  const mine = members.find((m) => m.user_id === userId);
  const [active] = await db<Person[]>`
    select t.user_id, p.nickname, p.avatar_id from turns t join rounds r on r.id = t.round_id
    join profiles p on p.id = t.user_id
    where r.group_id = ${groupId} and r.status = 'IN_PROGRESS' and t.status = 'ACTIVE'`;
  return {
    id: group.id,
    name: group.name,
    owner_id: group.owner_id,
    join_code: group.join_code,
    current_prompt_seq: group.next_prompt_seq,
    next_open_at: group.next_open_at,
    day: dayCount(group.created_at, now, group.time_zone),
    active: active ?? null,
    notify: mine?.notify ?? true,
    on_home: mine?.on_home ?? true,
    members: members.map(({ notify: _, on_home: __, ...person }) => person),
  };
}

export async function myGroups(db: Db, userId: string, now: Date) {
  const rows = await db<{ group_id: string }[]>`
    select group_id from group_members where user_id = ${userId} and left_at is null
    order by joined_at`;
  return Promise.all(rows.map(async (r) => ({
    ...await groupDetail(db, userId, r.group_id, now),
    games_to_do: await gamesToDo(db, userId, r.group_id),
  })));
}

const isResting = (t: Turn, now: Date) =>
  Boolean(t.rest_until && t.rest_until > now) &&
  (t.status === "WAITING" || t.status === "ACTIVE");

/** 입력물과 다른 사람의 역할은 담지 않는다. 제시어는 차례에서 이미 본 사람에게만 준다. */
export async function currentRoundView(
  db: Db,
  userId: string,
  groupId: string,
  now: Date,
  language: Language,
) {
  await requireMember(db, groupId, userId);
  const round = await currentRound(db, groupId);
  if (!round) return null;
  const turns = (await turnsOf(db, round.id)).filter((t) => t.status !== "REMOVED");
  const who = await people(db, turns.map((t) => t.user_id), language);
  const mine = turns.find((t) => t.user_id === userId);
  const active = turns.find((t) => t.status === "ACTIVE");
  return {
    round_id: round.id,
    prompt_seq: round.prompt_seq,
    prompt: mine?.input_kind === "PROMPT" ? promptOf(round, language) : null,
    opened_at: round.opened_at,
    steps: turns.map((t, i) => ({
      position: i + 1,
      ...who.get(t.user_id)!,
      status: t.status,
      resting: isResting(t, now),
    })),
    my_turn: mine ? { turn_id: mine.id, role: mine.role, status: mine.status } : null,
    nudge_available_at: active && active !== mine ? await nudgeableAt(db, userId, active) : null,
  };
}

export async function widget(db: Db, userId: string, groupId: string, language: Language) {
  await requireMember(db, groupId, userId);
  const [group] = await db<Group[]>`select * from groups where id = ${groupId}`;
  const view = {
    state: "IDLE" as WidgetState,
    group_id: group.id,
    group_name: group.name,
    text: null as string | null,
    drawing_url: null as string | null,
    blurred: false,
    drawing_by: null as string | null,
    active_nickname: null as string | null,
    nudge_available_at: null as Date | null,
    next_open_at: group.next_open_at,
  };
  const show = async (turn: Turn | null, blurred = false) => {
    if (!turn) return;
    view.drawing_url = drawingUrl(turn.id, blurred);
    view.blurred = blurred;
    view.drawing_by = (await people(db, [turn.user_id], language)).get(turn.user_id)!.nickname;
  };

  const round = await currentRound(db, groupId);
  if (!round) {
    const [last] = await db<Round[]>`
      select * from rounds where group_id = ${groupId} and status = 'COMPLETED'
      order by closed_at desc limit 1`;
    if (last && (await canSeeResult(db, last, userId))) {
      view.state = "COMPLETED";
      const drawing = await latestDrawing(db, last.id);
      if (drawing && !(await hasBlocked(db, userId, drawing.user_id))) await show(drawing);
    }
    return view;
  }

  const turns = await turnsOf(db, round.id);
  const active = turns.find((t) => t.status === "ACTIVE")!;
  view.active_nickname =
    (await people(db, [active.user_id], language)).get(active.user_id)!.nickname;
  if (active.user_id !== userId) {
    const drawing = await latestDrawing(db, round.id);
    view.state = drawing ? "LATEST_DRAWING" : "WAITING";
    view.nudge_available_at = await nudgeableAt(db, userId, active);
    await show(drawing, true);
  } else if (active.input_kind === "PROMPT") {
    view.state = "PROMPT";
    view.text = promptOf(round, language);
  } else {
    view.state = "MY_TURN";
    if (active.input_kind === "TEXT") {
      view.text = (await getSubmission(db, active.input_turn_id!))!.body;
    } else {
      await show(turns.find((t) => t.id === active.input_turn_id)!);
    }
  }
  return view;
}

/** 완성 전에 들어온 멤버이거나 직접 참여한 멤버. */
async function canSeeResult(db: Db, round: Round, userId: string): Promise<boolean> {
  const member = await getMember(db, round.group_id, userId);
  if (!member || member.left_at || !round.closed_at) return false;
  if (member.joined_at <= round.closed_at) return true;
  const [turn] = await db`
    select 1 from turns where round_id = ${round.id} and user_id = ${userId}`;
  return Boolean(turn);
}

const summary = (r: Round, language: Language) => ({
  round_id: r.id,
  prompt_seq: r.prompt_seq,
  prompt: promptOf(r, language),
  guessed_correctly: r.guessed_correctly,
  guess_close: r.guess_close,
  closed_at: r.closed_at,
});

export async function history(db: Db, userId: string, groupId: string, language: Language) {
  const member = await requireMember(db, groupId, userId);
  const rows = await db<(Round & { comment_count: number })[]>`
    select r.*, (select count(*)::int from comments c where c.round_id = r.id
      and c.user_id not in (${blockedEitherWay(db, userId)})
      and c.id not in (${reportedByMe(db, userId, "COMMENT")})) as comment_count
    from rounds r where group_id = ${groupId} and status = 'COMPLETED'
      and (closed_at >= ${member.joined_at} or exists (
        select 1 from turns t where t.round_id = r.id and t.user_id = ${userId}))
    order by prompt_seq desc`;
  return rows.map((r) => ({ ...summary(r, language), comment_count: r.comment_count }));
}

/** 결과를 볼 수 있는 완성된 라운드. */
export async function requireResult(db: Db, userId: string, roundId: string): Promise<Round> {
  const [round] = await db<Round[]>`select * from rounds where id = ${roundId}`;
  if (!round) throw notFound();
  await requireMember(db, round.group_id, userId);
  if (round.status !== "COMPLETED") {
    throw conflict("ROUND_NOT_FINISHED", ERRORS.ROUND_NOT_FINISHED);
  }
  if (!(await canSeeResult(db, round, userId))) throw notFound();
  return round;
}

/** 탈퇴해서 지운 기록이면 보는 사람의 언어로 알려 준다. 지운 기록은 내용의 해시를 비워 둔다. */
function erasedText(s: Submission, language: Language): string | null {
  if (s.content_hash) return null;
  return ERASED[s.body === ERASED.drawing.ko ? "drawing" : "text"][language];
}

export async function result(db: Db, userId: string, roundId: string, language: Language) {
  const round = await requireResult(db, userId, roundId);
  const steps = await db<
    (Submission & {
      user_id: string;
      nickname: string;
      gone: boolean;
      hidden: boolean;
      role: Turn["role"];
    })[]
  >`
    select s.*, t.user_id, p.nickname, p.deleted_at is not null as gone, t.role,
      p.id in (${blockedByMe(db, userId)})
        or t.id in (${reportedByMe(db, userId, "TURN")}) as hidden
    from turns t
    join submissions s on s.turn_id = t.id join profiles p on p.id = t.user_id
    where t.round_id = ${roundId} order by t.position`;
  const [likes] = await db<{ like_count: number; liked: boolean }[]>`
    select count(*)::int as like_count, coalesce(bool_or(user_id = ${userId}), false) as liked
    from round_likes where round_id = ${roundId}`;
  return {
    ...summary(round, language),
    ...likes,
    steps: steps.map((s) => ({
      turn_id: s.turn_id,
      user_id: s.user_id,
      nickname: s.gone ? GONE_NAME[language] : s.nickname,
      role: s.role,
      /** 신고할 것이 남아 있는가. 이미 지웠거나 가린 것은 신고할 수 없다. */
      reportable: s.user_id !== userId && !s.hidden && s.content_hash !== "",
      text: s.hidden ? HIDDEN[language] : erasedText(s, language) ?? s.body,
      drawing_url: s.image_key && !s.hidden ? drawingUrl(s.turn_id) : null,
    })),
  };
}

/** 프로필 사진으로 고를 수 있는, 완성된 릴레이에서 내가 그린 그림. 진행 중인 그림은 답이 새므로 뺀다. */
export async function myDrawings(db: Db, userId: string, language: Language) {
  const rows = await db<{ id: string; prompt_text: string; versions: Versions }[]>`
    select t.id, r.prompt_text, r.versions from turns t
    join submissions s on s.turn_id = t.id join rounds r on r.id = t.round_id
    join group_members m on m.group_id = r.group_id and m.user_id = t.user_id and m.left_at is null
    where t.user_id = ${userId} and s.kind = 'DRAWING' and r.status = 'COMPLETED'
    order by r.closed_at desc limit 60`;
  return rows.map((r) => ({ drawing_url: drawingUrl(r.id), prompt: promptOf(r, language) }));
}

export function turnInputView(turn: Turn, text: string | null) {
  return {
    role: turn.role,
    kind: turn.input_kind,
    text,
    drawing_url: text === null ? drawingUrl(turn.input_turn_id!) : null,
    drawing_id: text === null ? turn.input_turn_id : null,
  };
}

/** 볼 수 있는 릴레이의 그림이나 글을 만든 사람. 이어 그리는 사람은 끝나기 전에도 앞 그림을 본다. */
export async function requireTurnWork(db: Db, userId: string, turnId: string): Promise<string> {
  const [work] = await db<{ user_id: string; round_id: string; kind: string }[]>`
    select t.user_id, t.round_id, s.kind from turns t join submissions s on s.turn_id = t.id
    where t.id = ${turnId} and s.content_hash <> ''`;
  if (!work) throw notFound();
  if (work.kind === "DRAWING") await drawingKey(db, userId, turnId, false);
  else await requireResult(db, userId, work.round_id);
  return work.user_id;
}

/** 그림을 볼 권한을 확인하고 저장소 키를 돌려준다. */
export async function drawingKey(
  db: Db,
  userId: string,
  turnId: string,
  blurred: boolean,
): Promise<string> {
  const [row] = await db<{ user_id: string; round_id: string; image_key: string }[]>`
    select t.user_id, t.round_id, s.image_key from turns t join submissions s on s.turn_id = t.id
    where t.id = ${turnId} and s.kind = 'DRAWING'`;
  if (!row) throw notFound();
  const [round] = await db<Round[]>`select * from rounds where id = ${row.round_id}`;
  await requireMember(db, round.group_id, userId);

  if (blurred) {
    // 진행 중인 라운드의 최신 그림은 그룹 멤버면 누구나 흐린 버전으로 본다.
    const latest = round.status === "IN_PROGRESS" ? await latestDrawing(db, round.id) : null;
    if (latest?.id !== turnId) throw notFound();
    return `${row.image_key}.blurred.png`;
  }
  let allowed = row.user_id === userId;
  if (!allowed && round.status === "COMPLETED") allowed = await canSeeResult(db, round, userId);
  if (!allowed && round.status === "IN_PROGRESS") {
    const [turn] = await db`
      select 1 from turns where round_id = ${round.id} and user_id = ${userId}
        and status = 'ACTIVE' and input_turn_id = ${turnId}`;
    allowed = Boolean(turn);
  }
  if (!allowed) throw notFound();
  return `${row.image_key}.png`;
}
