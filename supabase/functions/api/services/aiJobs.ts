// LLM을 부르는 일. 실패하면 간격을 늘려 다시 하고, 게임 진행을 막지 않는다.
import type { Sql } from "../db.ts";
import { resize } from "../domain/drawing.ts";
import type { Mode } from "../domain/games.ts";
import { rasterize } from "../domain/raster.ts";
import { collapse, lengthOf } from "../domain/text.ts";
import type { GameAi } from "../gameAi.ts";
import type { DrawingStore } from "../storage.ts";
import { lockGroup } from "./access.ts";
import { generatePrompts } from "./gamePrompts.ts";
import { advance, everyoneAgreed, getSession, submissionsOf } from "./games.ts";

const MAX_ATTEMPTS = 4; // 3, 6, 12분 간격. 가장 긴 호출보다 길어야 두 번 부르지 않는다.
const IMAGE_SIDE = 512;
export const RUBRIC_VERSION = 1;

class Skip extends Error {}

/** 할 일을 하나 가져와 끝낸다. 다음 시도 시각을 먼저 잡아 두므로 동시에 돌아도 겹치지 않는다. */
export async function runNextJob(
  sql: Sql,
  store: DrawingStore,
  ai: GameAi,
  now: () => Date,
): Promise<boolean> {
  const [job] = await sql<{ job_key: string; attempts: number }[]>`
    update ai_jobs set status = 'RUNNING', attempts = attempts + 1, updated_at = ${now()},
      next_attempt_at = ${now()}::timestamptz + interval '3 minutes' * power(2, attempts)
    where job_key = (
      select job_key from ai_jobs
      where status in ('PENDING', 'RUNNING') and next_attempt_at <= ${now()}
      order by next_attempt_at limit 1 for update skip locked)
    returning job_key, attempts`;
  if (!job) return false;
  const [kind, target] = job.job_key.split(":");
  const finish = (status: string, error: string | null) =>
    sql`
      update ai_jobs set status = ${status}, last_error = ${error}, updated_at = ${now()}
      where job_key = ${job.job_key} and status = 'RUNNING'`;
  try {
    if (kind === "prompts") await generatePrompts(sql, ai, target as Mode, job.job_key, now);
    else await reviewSession(sql, store, ai, target, now);
    await finish("SUCCEEDED", null);
  } catch (e) {
    const message = e instanceof Error ? e.message.slice(0, 300) : "unknown";
    if (!(e instanceof Skip)) console.error("ai job failed", job.job_key, message);
    await finish(
      e instanceof Skip ? "SKIPPED" : job.attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
      message,
    );
  }
  // 툭AI만 기다리던 투표를 끝낸다.
  if (kind === "judge") {
    const { group_id } = await getSession(sql, target);
    await sql.begin(async (tx) => {
      await lockGroup(tx, group_id);
      await advance(tx, target, now());
    });
  }
  return true;
}

async function reviewSession(
  sql: Sql,
  store: DrawingStore,
  ai: GameAi,
  sessionId: string,
  now: () => Date,
) {
  const session = await getSession(sql, sessionId);
  const drawings = await submissionsOf(sql, sessionId);
  // 투표가 시작된 뒤 동의를 거둔 사람이 있을 수 있어 보내기 직전에 다시 확인한다.
  if (!(await everyoneAgreed(sql, drawings.map((d) => d.user_id)))) throw new Skip("NO_CONSENT");

  let submissionId: string | null = null;
  let score: number | null = null;
  let comment: string;
  if (session.mode === "BATTLE") {
    // 그린 순서나 이름을 짐작할 수 없게 무작위 ID 순서로 놓고 번호만 붙인다.
    const candidates = drawings.toSorted((a, b) => (a.id < b.id ? -1 : 1))
      .map((d, i) => ({ ...d, candidate: `candidate_${i + 1}` }));
    const images = await Promise.all(candidates.map(async ({ candidate, image_key }) => ({
      candidate,
      png: resize(await store.get(image_key!), IMAGE_SIDE),
    })));
    const pick = await ai.pick(session.keyword, images);
    submissionId = candidates.find((c) => c.candidate === pick.candidate)?.id ?? null;
    if (!submissionId) throw new Error("후보에 없는 그림을 골랐습니다.");
    comment = pick.comment;
  } else {
    const strokes = drawings.flatMap((d) => d.strokes!);
    const rating = await ai.rate(session.keyword, rasterize(strokes, IMAGE_SIDE));
    if (!Number.isInteger(rating.score) || rating.score < 0 || rating.score > 100) {
      throw new Error("점수가 0~100이 아닙니다.");
    }
    score = rating.score;
    comment = rating.comment;
  }
  comment = collapse(String(comment ?? ""));
  if (!comment || lengthOf(comment) > 120) throw new Error("코멘트 길이가 맞지 않습니다.");

  await sql.begin(async (tx) => {
    await lockGroup(tx, session.group_id);
    const latest = await getSession(tx, sessionId);
    if (latest.mode === "BATTLE" && latest.status !== "VOTING") throw new Skip("LATE");
    await tx`
      insert into game_ai_reviews
        (session_id, submission_id, score, comment, model, rubric_version, created_at)
      values (${sessionId}, ${submissionId}, ${score}, ${comment}, ${ai.model}, ${RUBRIC_VERSION},
        ${now()})
      on conflict do nothing`;
  });
}
