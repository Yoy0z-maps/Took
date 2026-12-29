// 한국어로 먼저 쓴 제시어를 언어마다 다시 쓴다. 새 제시어와 이미 쓰는 제시어를 같은 길로 다룬다.
import type { Db, Sql } from "../db.ts";
import type { Kind } from "../domain/kinds.ts";
import { KINDS } from "../domain/kinds.ts";
import { DEFAULT_ZONE, localDate } from "../domain/schedule.ts";
import { answerKey, collapse, lengthOf, mentions, normalize } from "../domain/text.ts";
import type { Version, Versions } from "../domain/versions.ts";
import type { GameAi } from "../gameAi.ts";
import { type Language, TRANSLATED } from "../i18n.ts";

/** 한 번에 다시 쓰는 수. 함수의 실행 시간 안에 쓰기, 검수, 힌트 검사까지 끝나야 한다. */
const BATCH = 10;

/** 언어마다 글자 하나에 담기는 뜻의 양이 다르다. [제시어, 라이어 제시어, 힌트 최소, 힌트 최대, 분류] */
const LIMITS: Record<Language, [number, number, number, number, number]> = {
  ko: [24, 12, 8, 60, 20],
  en: [40, 24, 15, 130, 30],
  ja: [28, 14, 8, 70, 20],
  "zh-Hans": [20, 10, 5, 50, 16],
  "zh-Hant": [20, 10, 5, 50, 16],
};

export interface Concept {
  id: string;
  category: string | null;
  keyword: string;
  aliases: string[];
  liar_hint: string | null;
}

const between = (text: string | null, min: number, max: number) =>
  text !== null && lengthOf(text) >= min && lengthOf(text) <= max;

/** 코드로 확실히 알 수 있는 문제. 없으면 null. */
export function findVersionProblem(kind: Kind, language: Language, v: Version): string | null {
  const [long, short, hintMin, hintMax, category] = LIMITS[language];
  if (!normalize(v.keyword) || !between(v.keyword, 1, kind === "LIAR" ? short : long)) {
    return "제시어 길이";
  }
  if (kind !== "RELAY" && !between(v.category, 1, category)) return "분류 길이";
  if (kind !== "LIAR") return null;
  if (!between(v.liar_hint, hintMin, hintMax)) return "힌트 길이";
  if ([v.keyword, ...v.aliases].some((a) => mentions(v.liar_hint!, a))) return "힌트에 정답이 있음";
  if (mentions(v.category!, v.keyword)) return "분류에 정답이 있음";
  return null;
}

/** 이어 그리기와 새 게임은 표가 다르지만 versions와 drafts는 같다. */
const tableOf = (kind: Kind) => kind === "RELAY" ? "prompts" : "game_prompts";
/** 새로 만들어 아직 검수하지 않은 상태. 이 언어로 살릴 수 없으면 버린다. */
const ALIVE = ["PENDING", "APPROVED", "PUBLISHED", "READY"];

const missing = (db: Db, kind: Kind, language: Language) =>
  db<(Concept & { status: string })[]>`
    select id::text as id, status, ${
    kind === "RELAY"
      ? db`null as category, text as keyword, aliases, null as liar_hint`
      : db`category, keyword, '{}'::text[] as aliases, liar_hint`
  }
    from ${db(tableOf(kind))}
    where status in ${db(ALIVE)} and not (versions || drafts) ? ${language}
      ${kind === "RELAY" ? db`` : db`and mode = ${kind}`}
    order by created_at, id limit ${BATCH}`;

export const localizeKey = (kind: Kind, language: Language, first: string, now: Date) =>
  `localize:${kind}:${language}:${localDate(now, DEFAULT_ZONE)}:${first}`;

/** 아직 쓰지 않은 언어가 있으면 할 일을 쌓는다. 같은 묶음은 하루에 한 번만 쌓인다. */
export async function queueLocalization(db: Db, now: Date): Promise<number> {
  let queued = 0;
  for (const kind of KINDS) {
    for (const language of TRANSLATED) {
      const [first] = await missing(db, kind, language);
      if (!first) continue;
      const { count } = await db`
        insert into ai_jobs (job_key, next_attempt_at, updated_at)
        values (${localizeKey(kind, language, first.id, now)}, ${now}, ${now})
        on conflict do nothing`;
      queued += count;
    }
  }
  return queued;
}

/**
 * 한 묶음을 한 언어로 다시 쓴다. 통과한 것부터 저장하고, 남은 것이 있으면 오류를 내서 다시 하게 한다.
 * 마지막 시도에서도 통과하지 못하면 그 언어로는 살릴 수 없는 개념으로 본다.
 */
export async function localizeBatch(
  sql: Sql,
  ai: GameAi,
  kind: Kind,
  language: Language,
  last: boolean,
  now: () => Date,
) {
  const concepts = await missing(sql, kind, language);
  if (!concepts.length) return;
  const written = await ai.localize(kind, language, concepts);
  if (written.length !== concepts.length) throw new Error("다시 쓴 제시어의 개수가 다릅니다.");

  const seen = new Set<string>();
  const checked = written.map((raw) => {
    if (!raw) return { version: null, problem: null };
    const version: Version = {
      category: kind === "RELAY" ? null : collapse(raw.category ?? ""),
      keyword: collapse(raw.keyword ?? ""),
      aliases: (raw.aliases ?? []).map(collapse).filter(Boolean).slice(0, 8),
      liar_hint: kind === "LIAR" ? collapse(raw.liar_hint ?? "") : null,
      note: collapse(raw.note ?? ""),
    };
    const key = answerKey(version.keyword);
    const problem = findVersionProblem(kind, language, version) ?? (seen.has(key) ? "중복" : null);
    seen.add(key);
    return { version, problem };
  });

  const asked = checked.flatMap((c) => c.version && !c.problem ? [c.version] : []);
  if (asked.length) {
    const reviews = await ai.reviewVersions(kind, language, asked);
    if (reviews.length !== asked.length) throw new Error("검수 결과의 개수가 다릅니다.");
    // 정답을 모르는 채 힌트만 보고 확신할 수 있으면 너무 쉬운 힌트다.
    const guesses = kind === "LIAR"
      ? await ai.guess(
        asked.map((v) => ({ category: v.category!, hint: v.liar_hint! })),
        language,
      )
      : [];
    for (const c of checked) {
      const i = asked.indexOf(c.version!);
      if (i < 0) continue;
      const answers = [asked[i].keyword, ...asked[i].aliases].map(answerKey);
      c.problem = reviews[i] ??
        (guesses[i] && answers.includes(answerKey(guesses[i])) ? "힌트만 보고 바로 맞힘" : null);
    }
  }

  let failed = 0;
  await sql.begin(async (tx) => {
    for (const [i, { version, problem }] of checked.entries()) {
      if (problem && !last) {
        console.warn("prompt version dropped", kind, language, problem);
        failed++;
        continue;
      }
      await saveDraft(tx, kind, concepts[i], language, problem ? null : version, now());
    }
  });
  if (failed) throw new Error(`${language}로 다시 쓸 제시어가 ${failed}개 남았습니다.`);
}

async function saveDraft(
  db: Db,
  kind: Kind,
  concept: Concept & { status: string },
  language: Language,
  version: Version | null,
  now: Date,
) {
  const table = db(tableOf(kind));
  const entry = db.json({ [language]: version } as never);
  const id = kind === "RELAY" ? db`${concept.id}::integer` : db`${concept.id}::uuid`;
  if (version) {
    await db`update ${table} set drafts = drafts || ${entry}, drafted_at = ${now} where id = ${id}`;
  } else if (concept.status === "PENDING") {
    // 새 개념은 모든 언어에서 살아야 쓴다.
    const reason = kind === "RELAY" ? db`` : db`, reject_reason = ${`${language}로 살리기 어려움`}`;
    await db`
      update ${table} set drafts = drafts || ${entry}, status = 'REJECTED' ${reason}
      where id = ${id} and status = 'PENDING'`;
  } else {
    // 이미 쓰는 개념은 그 언어를 쓰지 않는 그룹에서 계속 쓴다.
    await db`update ${table} set versions = versions || ${entry} where id = ${id}`;
  }
}

export interface Waiting {
  id: string;
  kind: Kind;
  category: string | null;
  keyword: string;
  liar_hint: string | null;
  versions: Versions;
  /** 이미 쓰는 제시어에 언어만 더하는 것이면 true */
  added: boolean;
  touched_at: Date;
}

/** 모든 언어로 다시 써서 John이 볼 수 있는 제시어. */
export const waitingForReview = (db: Db) =>
  db<Waiting[]>`
    select * from (
      select 'RELAY:' || id as id, 'RELAY' as kind, null as category, text as keyword,
        null as liar_hint, versions || drafts as versions, status <> 'PENDING' as added,
        greatest(created_at, drafted_at) as touched_at, id::text as tie
      from prompts
      where status in ('PENDING', 'APPROVED', 'PUBLISHED')
        and (status = 'PENDING' or drafts <> '{}') and (versions || drafts) ?& ${[...TRANSLATED]}
      union all
      select id::text, mode, category, keyword, liar_hint, versions || drafts, status <> 'PENDING',
        greatest(created_at, drafted_at), id::text
      from game_prompts
      where status in ('PENDING', 'READY')
        and (status = 'PENDING' or drafts <> '{}') and (versions || drafts) ?& ${[...TRANSLATED]}
    ) w order by added, touched_at, tie`;

/** 승인하면 모든 언어를 한 번에 쓴다. 버리면 새 개념은 버리고, 이미 쓰는 개념은 더하려던 언어만 뺀다. */
export async function decide(db: Db, id: string, ok: boolean) {
  const relay = id.startsWith("RELAY:");
  const table = db(relay ? "prompts" : "game_prompts");
  const which = relay ? db`id = ${id.slice(6)}::integer` : db`id = ${id}::uuid`;
  if (ok) {
    await db`
      update ${table} set versions = versions || drafts, drafts = '{}',
        status = case when status = 'PENDING' then ${relay ? "APPROVED" : "READY"} else status end
      where ${which} and status in ${db(ALIVE)} and (status = 'PENDING' or drafts <> '{}')`;
  } else {
    await db`
      update ${table} set
        versions = case when status = 'PENDING' then versions else versions ||
          (select coalesce(jsonb_object_agg(k, null), '{}') from jsonb_object_keys(drafts) k) end,
        drafts = '{}',
        status = case when status = 'PENDING' then 'REJECTED' else status end
      where ${which} and status in ${db(ALIVE)} and (status = 'PENDING' or drafts <> '{}')`;
  }
}
