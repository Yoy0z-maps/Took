// 새 게임의 제시어. LLM이 만들고, 코드와 다른 LLM 호출로 거른 뒤, 사람이 승인한 것만 쓴다.
import type { Db, Sql } from "../db.ts";
import type { Mode } from "../domain/games.ts";
import { MODES } from "../domain/games.ts";
import { DEFAULT_ZONE, localDate } from "../domain/schedule.ts";
import { collapse, lengthOf, normalize } from "../domain/text.ts";
import type { GameAi } from "../gameAi.ts";
import { queueLocalization } from "./localize.ts";

export const PROMPT_VERSION = 2;
/** 가장 많이 쓴 그룹 기준으로 이만큼(일) 남지 않으면 새로 만든다. */
const MIN_STOCK = 14;
/** 한 번에 만드는 수. 라이어 게임은 힌트가 너무 쉬워 떨어지는 것이 많다. */
const BATCH: Record<Mode, number> = { BATTLE: 20, CHALLENGE: 20, LIAR: 24 };

export interface GamePrompt {
  category: string;
  keyword: string;
  /** 정답을 가리키는 다른 말. 라이어 힌트에 새어 나갔는지 검사할 때만 쓴다. */
  synonyms: string[];
  liar_hint: string | null;
  difficulty: "EASY" | "NORMAL";
  hint_difficulty: "EASY" | "MEDIUM" | "HARD" | null;
}
export type Checked = GamePrompt & { problem: string | null };

const between = (text: string, min: number, max: number) =>
  lengthOf(text) >= min && lengthOf(text) <= max;

/** 코드로 확실히 알 수 있는 문제. 없으면 null. */
export function findProblem(mode: Mode, p: GamePrompt): string | null {
  if (typeof p.keyword !== "string" || typeof p.category !== "string") return "빠진 값이 있음";
  if (!between(p.category, 1, 20)) return "카테고리 길이";
  if (!normalize(p.keyword) || !between(p.keyword, 1, mode === "LIAR" ? 12 : 24)) {
    return "제시어 길이";
  }
  if (!["EASY", "NORMAL"].includes(p.difficulty)) return "난이도";
  if (mode !== "LIAR") return p.liar_hint === null ? null : "필요 없는 힌트";
  if (typeof p.liar_hint !== "string" || !between(p.liar_hint, 8, 60)) return "힌트 길이";
  if (!["EASY", "MEDIUM", "HARD"].includes(p.hint_difficulty ?? "")) return "힌트 난이도";
  const hint = normalize(p.liar_hint);
  const answers = [p.keyword, ...(p.synonyms ?? [])].map(normalize);
  if (answers.some((a) => a && hint.includes(a))) return "힌트에 정답이 있음";
  if (normalize(p.category).includes(normalize(p.keyword))) return "카테고리에 정답이 있음";
  return null;
}

/** 만들고, 거르고, 통과 여부를 붙인다. 같은 제시어는 처음 것만 남긴다. */
export async function writePrompts(ai: GameAi, mode: Mode, used: string[]): Promise<Checked[]> {
  const seen = new Set(used.map(normalize));
  const checked: Checked[] = [];
  for (const raw of await ai.write(mode, used, BATCH[mode])) {
    const p = {
      ...raw,
      keyword: collapse(String(raw.keyword ?? "")),
      category: collapse(String(raw.category ?? "")),
      liar_hint: raw.liar_hint ? collapse(raw.liar_hint) : null,
      hint_difficulty: mode === "LIAR" ? raw.hint_difficulty : null,
    };
    const problem = findProblem(mode, p);
    const key = normalize(p.keyword);
    if (problem || seen.has(key)) {
      console.warn("game prompt dropped", mode, problem ?? "중복");
      continue;
    }
    seen.add(key);
    checked.push({ ...p, problem: null });
  }
  if (!checked.length) throw new Error("쓸 수 있는 제시어 후보가 없습니다.");

  const reviews = await ai.review(mode, checked);
  if (reviews.length !== checked.length) throw new Error("검수 결과의 개수가 다릅니다.");
  // 정답을 모르는 채 힌트만 보고 확신할 수 있으면 너무 쉬운 힌트다.
  const guesses = mode === "LIAR"
    ? await ai.guess(checked.map((p) => ({ category: p.category, hint: p.liar_hint! })), "ko")
    : null;
  if (guesses && guesses.length !== checked.length) throw new Error("힌트 검사 개수가 다릅니다.");
  return checked.map((p, i) => {
    const answers = [p.keyword, ...p.synonyms].map(normalize);
    const tooEasy = guesses?.[i] && answers.includes(normalize(guesses[i]));
    return { ...p, problem: reviews[i] ?? (tooEasy ? "힌트만 보고 바로 맞힘" : null) };
  });
}

/** 한 묶음을 만들어 저장한다. 통과하지 못한 것도 이유와 함께 남겨 다시 만들지 않게 한다. */
export async function generatePrompts(
  sql: Sql,
  ai: GameAi,
  mode: Mode,
  jobKey: string,
  now: () => Date,
) {
  const used = await sql<{ keyword: string }[]>`
    select keyword from game_prompts where mode = ${mode} order by created_at desc limit 400`;
  const prompts = await writePrompts(ai, mode, used.map((u) => u.keyword));
  await sql.begin(async (tx) => {
    for (const p of prompts) {
      await tx`
        insert into game_prompts (mode, category, keyword, liar_hint, difficulty, hint_difficulty,
          status, reject_reason, model, prompt_version, job_key, created_at)
        values (${mode}, ${p.category}, ${p.keyword}, ${p.liar_hint}, ${p.difficulty},
          ${p.hint_difficulty}, ${p.problem ? "REJECTED" : "PENDING"},
          ${p.problem}, ${ai.model}, ${PROMPT_VERSION}, ${jobKey}, ${now()})
        on conflict (mode, normalized) do nothing`;
    }
  });
  if (prompts.every((p) => p.problem)) throw new Error("통과한 제시어가 없습니다.");
}

/** 그 게임을 가장 많이 한 그룹이 앞으로 쓸 수 있는 제시어 수. */
async function stockOf(db: Db, mode: Mode, now: Date): Promise<number> {
  const [{ stock }] = await db<{ stock: number }[]>`
    select least(
      (select count(*) from game_prompts where mode = ${mode} and status in ('READY', 'PENDING')),
      (select min((select count(*) from unused_game_prompts(g.id, ${mode}, ${now})))
        from groups g where ${mode} = any(g.games))
    )::int as stock`;
  return stock;
}

/** 모자란 게임마다 하루에 한 번만 만드는 일을 쌓는다. */
export async function stockPrompts(db: Db, now: Date): Promise<number> {
  let queued = 0;
  for (const mode of MODES) {
    if ((await stockOf(db, mode, now)) >= MIN_STOCK) continue;
    // 언어마다 다시 쓰느라 호출이 많다. 검수를 기다리는 것이 넉넉하면 더 만들지 않는다.
    const waiting =
      await db`select 1 from game_prompts where mode = ${mode} and status = 'PENDING'`;
    if (waiting.length >= MIN_STOCK) continue;
    const { count } = await db`
      insert into ai_jobs (job_key, next_attempt_at, updated_at)
      values (${`prompts:${mode}:${localDate(now, DEFAULT_ZONE)}`}, ${now}, ${now})
      on conflict do nothing`;
    queued += count;
  }
  return queued + await queueLocalization(db, now);
}
