// 제시어 검수. 개념 하나를 모든 언어와 함께 한 번에 본다. 디스코드에는 목록과 링크만 보내고, 승인은 검수 페이지에서 버튼을 눌러야 된다.
import { jwtVerify, SignJWT } from "jose";
import type { Sql } from "../db.ts";
import { type Kind, KINDS } from "../domain/kinds.ts";
import { DomainError, invalid } from "../errors.ts";
import { koreanOnly, LANGUAGES, MODE_NAMES, TRANSLATED } from "../i18n.ts";
import { decide, type Waiting, waitingForReview } from "./localize.ts";

const NAMES: Record<Kind, string> = {
  RELAY: "이어 그리기",
  BATTLE: MODE_NAMES.BATTLE.ko,
  CHALLENGE: MODE_NAMES.CHALLENGE.ko,
  LIAR: MODE_NAMES.LIAR.ko,
};
const DAY = 86_400_000;
const LINK_DAYS = 7;
/** 검수하지 않은 제시어가 남아 있으면 이 간격으로 다시 알린다. */
const REMIND = 3 * DAY;

export interface Reviewer {
  /** 디스코드 웹훅 주소. 링크 서명에도 써서, 웹훅을 바꾸면 예전 링크도 막힌다. */
  webhook: string;
  /** 검수 페이지 주소 */
  page: string;
  post(webhook: string, message: object): Promise<void>;
}

const keyOf = (r: Reviewer) => new TextEncoder().encode(`took-review:${r.webhook}`);

export async function postToDiscord(webhook: string, message: object) {
  const r = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message),
  });
  // 주소가 비밀이므로 오류에 담지 않는다.
  if (!r.ok) throw new Error(`Discord ${r.status}`);
}

/** 운영자가 여는 링크. 비밀값은 # 뒤에 두어 페이지를 내주는 서버와 링크 미리보기에 전해지지 않게 한다. */
export async function reviewLink(reviewer: Reviewer, page: string, now: Date): Promise<string> {
  const token = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject("review")
    .setExpirationTime(new Date(now.getTime() + LINK_DAYS * DAY)).sign(keyOf(reviewer));
  return `${page}#${token}`;
}

/** 만들고 다시 쓰는 일이 모두 끝난 뒤 한 번에 모아 알린다. 보냈으면 true. */
export async function askForReview(sql: Sql, reviewer: Reviewer, now: Date): Promise<boolean> {
  if (!reviewer.webhook || !reviewer.page) return false;
  const [busy] = await sql`
    select 1 from ai_jobs where status in ('PENDING', 'RUNNING')
      and (job_key like 'prompts:%' or job_key like 'localize:%') limit 1`;
  const prompts = await waitingForReview(sql);
  if (!prompts.length) return false;
  const newest = new Date(Math.max(...prompts.map((p) => p.touched_at.getTime())));
  const [claimed] = await sql`
    update app_settings set game_review_sent_at = ${now}
    where game_review_sent_at <= ${new Date(now.getTime() - REMIND)}
      or (${!busy} and coalesce(game_review_sent_at, '-infinity') < ${newest})
    returning 1`;
  if (!claimed) return false;
  const link = await reviewLink(reviewer, reviewer.page, now);
  try {
    await reviewer.post(reviewer.webhook, {
      content: `검수할 제시어가 ${prompts.length}개 있어요. ` +
        `[검수 페이지 열기](<${link}>) (${LINK_DAYS}일 동안 열려요)`,
      embeds: KINDS.flatMap((kind) => {
        const lines = prompts.filter((p) => p.kind === kind).map(summaryLine);
        if (!lines.length) return [];
        // 디스코드는 한 메시지의 상자 글자를 모두 합쳐 6,000자까지 받는다.
        const shown: string[] = [];
        for (const line of lines) {
          if (shown.join("\n").length + line.length > 1400) break;
          shown.push(line);
        }
        const rest = lines.length - shown.length;
        return [{
          title: `${NAMES[kind]} ${lines.length}개`,
          description: shown.join("\n") + (rest ? `\n…외 ${rest}개` : ""),
        }];
      }),
      allowed_mentions: { parse: [] },
    });
  } catch (e) {
    // 다음 예약 작업에서 다시 보낸다.
    await sql`update app_settings set game_review_sent_at = null`;
    throw e;
  }
  return true;
}

const summaryLine = (p: Waiting) =>
  `• **${p.keyword}**${p.added ? " (언어 추가)" : ""}\n   ` +
  TRANSLATED.map((l) => p.versions[l]?.keyword ?? "없음").join(" / ");

export async function requireReviewer(
  reviewer: Reviewer,
  header: string | undefined,
  now: Date,
) {
  const token = header?.match(/^Bearer (.+)$/i)?.[1] ?? "";
  try {
    if (!reviewer.webhook) throw new Error();
    await jwtVerify(token, keyOf(reviewer), {
      algorithms: ["HS256"],
      subject: "review",
      requiredClaims: ["exp"],
      currentDate: now,
    });
  } catch {
    throw new DomainError(
      401,
      "REVIEW_LINK_EXPIRED",
      koreanOnly("링크가 만료됐어요. 새 알림을 확인하세요."),
    );
  }
}

export async function listReview(
  sql: Sql,
  reviewer: Reviewer,
  auth: string | undefined,
  now: Date,
) {
  await requireReviewer(reviewer, auth, now);
  const prompts = await waitingForReview(sql);
  return {
    prompts: prompts.map(({ id, kind, category, keyword, liar_hint, versions, added }) => ({
      id,
      mode: kind,
      category,
      keyword,
      liar_hint,
      versions,
      added,
    })),
    names: NAMES,
    languages: LANGUAGES,
  };
}

/** decisions: { 제시어 ID: 승인 여부 }. 이미 검수한 것은 건드리지 않는다. */
export async function saveReview(
  sql: Sql,
  reviewer: Reviewer,
  auth: string | undefined,
  decisions: unknown,
  now: Date,
) {
  await requireReviewer(reviewer, auth, now);
  const entries = Object.entries(decisions ?? {});
  const valid = entries.every(([id, ok]) =>
    /^([0-9a-f-]{36}|RELAY:\d{1,9})$/.test(id) && typeof ok === "boolean"
  );
  if (!entries.length || !valid) throw invalid(koreanOnly("검수 결과가 올바르지 않아요."));
  await sql.begin(async (tx) => {
    for (const [id, ok] of entries) await decide(tx, id, ok as boolean);
    // 이어 그리기는 승인한 순서대로 바로 번호를 붙여 내보낸다.
    await tx`select publish_prompts()`;
  });
  return { left: (await waitingForReview(sql)).length };
}
