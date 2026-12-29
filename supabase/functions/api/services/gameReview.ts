// 새 게임 제시어 검수. 디스코드에는 목록과 링크만 보내고, 승인은 검수 페이지에서 버튼을 눌러야 된다.
import { jwtVerify, SignJWT } from "jose";
import type { Sql } from "../db.ts";
import { type Mode, MODE_NAME, MODES } from "../domain/games.ts";
import { DomainError, invalid } from "../errors.ts";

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

interface Pending {
  id: string;
  mode: Mode;
  category: string;
  keyword: string;
  liar_hint: string | null;
}

const keyOf = (r: Reviewer) => new TextEncoder().encode(`took-review:${r.webhook}`);

const pendingPrompts = (sql: Sql) =>
  sql<Pending[]>`
    select id, mode, category, keyword, liar_hint from game_prompts
    where status = 'PENDING' order by mode, created_at, id`;

export async function postToDiscord(webhook: string, message: object) {
  const r = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message),
  });
  // 주소가 비밀이므로 오류에 담지 않는다.
  if (!r.ok) throw new Error(`Discord ${r.status}`);
}

/** 만드는 일이 모두 끝난 뒤 한 번에 모아 알린다. 보냈으면 true. */
export async function askForReview(sql: Sql, reviewer: Reviewer, now: Date): Promise<boolean> {
  if (!reviewer.webhook || !reviewer.page) return false;
  const [claimed] = await sql`
    update app_settings a set game_review_sent_at = ${now}
    where exists (select 1 from game_prompts where status = 'PENDING'
        and created_at > coalesce(a.game_review_sent_at, '-infinity'))
      and not exists (select 1 from ai_jobs
        where job_key like 'prompts:%' and status in ('PENDING', 'RUNNING'))
      or (exists (select 1 from game_prompts where status = 'PENDING')
        and a.game_review_sent_at <= ${new Date(now.getTime() - REMIND)})
    returning 1`;
  if (!claimed) return false;
  const prompts = await pendingPrompts(sql);
  const token = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject("review")
    .setExpirationTime(new Date(now.getTime() + LINK_DAYS * DAY)).sign(keyOf(reviewer));
  // 비밀값은 # 뒤에 두어 페이지를 내주는 서버와 링크 미리보기에 전해지지 않게 한다.
  const link = `${reviewer.page}#${token}`;
  try {
    await reviewer.post(reviewer.webhook, {
      content: `검수할 새 게임 제시어가 ${prompts.length}개 있어요. ` +
        `[검수 페이지 열기](<${link}>) (${LINK_DAYS}일 동안 열려요)`,
      embeds: MODES.flatMap((mode) => {
        const lines = prompts.filter((p) => p.mode === mode).map((p) =>
          `• **${p.keyword}** (${p.category})${p.liar_hint ? `\n   힌트: ${p.liar_hint}` : ""}`
        );
        if (!lines.length) return [];
        // 디스코드는 한 메시지의 상자 글자를 모두 합쳐 6,000자까지 받는다.
        const shown: string[] = [];
        for (const line of lines) {
          if (shown.join("\n").length + line.length > 1700) break;
          shown.push(line);
        }
        const rest = lines.length - shown.length;
        return [{
          title: `${MODE_NAME[mode]} ${lines.length}개`,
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

async function requireReviewer(reviewer: Reviewer, header: string | undefined, now: Date) {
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
    throw new DomainError(401, "REVIEW_LINK_EXPIRED", "링크가 만료됐어요. 새 알림을 확인하세요.");
  }
}

export async function listReview(
  sql: Sql,
  reviewer: Reviewer,
  auth: string | undefined,
  now: Date,
) {
  await requireReviewer(reviewer, auth, now);
  return { prompts: [...await pendingPrompts(sql)], names: MODE_NAME };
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
  const valid = entries.every(([id, ok]) => /^[0-9a-f-]{36}$/.test(id) && typeof ok === "boolean");
  if (!entries.length || !valid) throw invalid("검수 결과가 올바르지 않아요.");
  const pick = (ok: boolean) => entries.filter((e) => e[1] === ok).map((e) => e[0]);
  await sql.begin(async (tx) => {
    for (const [status, ids] of [["READY", pick(true)], ["REJECTED", pick(false)]] as const) {
      await tx`
        update game_prompts set status = ${status}
        where id = any(${ids}::uuid[]) and status = 'PENDING'`;
    }
  });
  return { left: (await pendingPrompts(sql)).length };
}
