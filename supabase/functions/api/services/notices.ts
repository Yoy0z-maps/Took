// 운영자가 Studio의 notices 테이블에 적는 공지.
import type { Db } from "../db.ts";
import type { Language } from "../i18n.ts";

type Written = Partial<Record<Language, string>> & { ko: string };

const inLanguage = (texts: Written, language: Language): string =>
  texts[language] ?? (language === "zh-Hant" ? texts["zh-Hans"] : undefined) ?? texts.en ??
    texts.ko;

export async function listNotices(db: Db, language: Language, now: Date) {
  const rows = await db<{ id: string; title: Written; body: Written; published_at: Date }[]>`
    select * from notices where published_at <= ${now} order by published_at desc limit 50`;
  return rows.map((n) => ({
    id: n.id,
    title: inLanguage(n.title, language),
    body: inLanguage(n.body, language),
    published_at: n.published_at,
  }));
}

/** 마지막으로 공지를 연 뒤에 올라온 것의 수. */
export async function unreadNotices(db: Db, userId: string, now: Date): Promise<number> {
  const [{ count }] = await db<{ count: number }[]>`
    select count(*)::int as count from notices n join profiles p on p.id = ${userId}
    where n.published_at <= ${now}
      and n.published_at > coalesce(p.notices_seen_at, p.created_at)`;
  return count;
}

export const seeNotices = (db: Db, userId: string, now: Date) =>
  db`update profiles set notices_seen_at = ${now} where id = ${userId}`;
