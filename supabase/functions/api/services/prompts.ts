import OpenAI from "openai";
import type { Db, Prompt } from "../db.ts";
import { SHARED } from "../gameAi.ts";
import { queueLocalization } from "./localize.ts";
import { collapse, lengthOf, normalize } from "../domain/text.ts";
import type { Difficulty } from "../domain/types.ts";

const WEEKLY: Record<Difficulty, number> = { EASY: 4, NORMAL: 3 };

const SYSTEM =
  `너는 친구들끼리 하는 그림 릴레이 게임의 제시어를 한국어로 만든다. 이 제시어는 나중에 영어, 일본어, 중국어로 다시 쓴다.
첫 사람이 제시어를 보고 그림을 그리고, 뒷사람들이 앞 그림만 보고 짐작해서 다시 그린 뒤, 마지막 사람이 처음 제시어를 맞힌다.

난이도
- EASY: 명사 하나. 예: 우산, 문어
- NORMAL: 형용사(관형형) + 명사. 예: 졸린 사자, 화난 감자

좋은 제시어
- ${SHARED}
- 손가락으로 1~2분 안에 그릴 수 있고, 그림만 보고 떠올릴 수 있다.
- 대학생 친구들이 웃을 만한 엉뚱함이 있되 누구나 아는 말이다.
- 한 주 안에서 소재(동물, 음식, 사물, 장소 등)가 겹치지 않는다.

쓰지 않는 것: 실존 인물, 상표, 캐릭터, 정치, 종교, 성적이거나 폭력적인 소재, 외모나 집단 비하, 추상 명사.

aliases에는 정답으로 인정할 같은 뜻의 표현만 넣고, 없으면 비워 둔다. 띄어쓰기 차이는 넣지 않는다.`;

export interface Candidate {
  text: string;
  difficulty: Difficulty;
  aliases: string[];
}
export type AskLlm = (used: string[]) => Promise<Candidate[]>;

const SCHEMA = {
  type: "object",
  properties: {
    prompts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          difficulty: { type: "string", enum: ["EASY", "NORMAL"] },
          aliases: { type: "array", items: { type: "string" } },
        },
        required: ["text", "difficulty", "aliases"],
        additionalProperties: false,
      },
    },
  },
  required: ["prompts"],
  additionalProperties: false,
};

export const askOpenAI = (apiKey: string, model: string): AskLlm => async (used) => {
  const response = await new OpenAI({ apiKey }).responses.create({
    model,
    instructions: SYSTEM,
    input: `EASY ${WEEKLY.EASY * 2}개, NORMAL ${WEEKLY.NORMAL * 2}개를 좋은 순서대로 만들어 줘.\n` +
      `이미 쓴 제시어(같거나 비슷한 것 금지): ${used.join(", ") || "없음"}`,
    text: { format: { type: "json_schema", name: "prompts", schema: SCHEMA, strict: true } },
  });
  if (response.status !== "completed" || !response.output_text) {
    throw new Error(`제시어 생성 실패: ${response.status}`);
  }
  return JSON.parse(response.output_text).prompts;
};

/** 형식이 맞고 겹치지 않는 후보로 정원을 채우고, 쉬움과 보통을 번갈아 놓는다. */
export function pickWeek(candidates: Candidate[], used: string[]): Candidate[] {
  const seen = new Set(used.map(normalize));
  const pools: Record<Difficulty, Candidate[]> = { EASY: [], NORMAL: [] };
  for (const { text: raw, difficulty, aliases } of candidates) {
    const text = collapse(raw);
    const key = normalize(text);
    const wellFormed = text.split(" ").length === (difficulty === "EASY" ? 1 : 2);
    if (!key || !wellFormed || lengthOf(text) > 40 || seen.has(key)) continue;
    if (pools[difficulty].length < WEEKLY[difficulty]) {
      seen.add(key);
      pools[difficulty].push({ text, difficulty, aliases });
    }
  }
  if (pools.EASY.length < WEEKLY.EASY || pools.NORMAL.length < WEEKLY.NORMAL) {
    throw new Error("쓸 수 있는 제시어 후보가 모자랍니다.");
  }
  return Array.from(
    { length: WEEKLY.EASY + WEEKLY.NORMAL },
    (_, i) => (i % 2 === 0 ? pools.EASY : pools.NORMAL)[Math.floor(i / 2)],
  );
}

/** 이번 주 7개를 만들어 검수 대기(PENDING)로 넣고, 다른 언어로 다시 쓸 일을 쌓는다. */
export async function generateWeek(db: Db, ask: AskLlm, now: Date): Promise<Candidate[]> {
  const used = (await db<Prompt[]>`select text from prompts order by id`).map((p) => p.text);
  const week = pickWeek(await ask(used), used);
  for (const { text, difficulty, aliases } of week) {
    await db`
      insert into prompts (text, difficulty, aliases, created_at)
      values (${text}, ${difficulty}, ${aliases}, ${now})`;
  }
  await queueLocalization(db, now);
  return week;
}
