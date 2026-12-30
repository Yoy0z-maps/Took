import type { Db, Sql } from "../db.ts";
import { invalid } from "../errors.ts";
import { ERRORS } from "../i18n.ts";
import type { PushMessage, PushOutcome, PushService } from "../expoPush.ts";
import { requireProfile } from "./groups.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const BATCH = 100; // Expo가 한 번에 받는 최대 개수
const MAX_ATTEMPTS = 6; // 1, 2, 4, 8, 16분 간격으로 다시 시도한다
const MAX_DEVICES = 10;
const GONE = "DeviceNotRegistered";
const APP_NAME = "Took!";

export function deviceToken(value: unknown): string {
  if (typeof value !== "string" || !/^Expo(nent)?PushToken\[[\w-]{1,100}\]$/.test(value)) {
    throw invalid(ERRORS.BAD_PUSH_TOKEN);
  }
  return value;
}

export async function saveDevice(db: Db, userId: string, token: string, now: Date) {
  await requireProfile(db, userId);
  await db`
    insert into device_tokens (token, user_id, updated_at) values (${token}, ${userId}, ${now})
    on conflict (token) do update set user_id = excluded.user_id, updated_at = excluded.updated_at`;
  await db`
    delete from device_tokens where token in (
      select token from device_tokens where user_id = ${userId}
      order by updated_at desc, token offset ${MAX_DEVICES})`;
}

export async function removeDevice(db: Db, userId: string, token: string) {
  await db`delete from device_tokens where token = ${token} and user_id = ${userId}`;
}

interface Claimed {
  id: string;
  recipient_id: string;
  payload: { body: string; group_id?: string; url?: string };
  attempts: number;
  /** 친구 알림처럼 그룹과 상관없으면 null */
  group_name: string | null;
  wanted: boolean;
}

/**
 * 보낼 알림을 가져오면서 다음 시도 시각을 미리 잡는다. 그래서 동시에 돌아도 같은 알림을 두 번
 * 가져가지 않고, 보내다가 멈추면 그 시각에 다시 시도된다.
 */
const claim = (sql: Sql, now: Date) =>
  sql<Claimed[]>`
    with claimed as (
      update notification_outbox set attempts = attempts + 1,
        next_attempt_at = ${now}::timestamptz + interval '1 minute' * power(2, attempts)
      where id in (
        select id from notification_outbox where status = 'PENDING' and next_attempt_at <= ${now}
        order by id limit ${BATCH} for update skip locked)
      returning *
    )
    select c.id, c.recipient_id, c.payload, c.attempts, g.name as group_name,
      c.created_at > ${new Date(now.getTime() - DAY)}
      and (g.id is null or exists (select 1 from group_members m
        where m.group_id = g.id and m.user_id = c.recipient_id and m.left_at is null
          and m.notify))
      and (c.kind in ('ROUND_COMPLETED', 'GAMES_OPENED', 'GAME_CLOSED',
          'FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'PORTRAIT', 'REMOVED')
        or exists (select 1 from turns t
          where t.id = (c.payload->>'turn_id')::uuid and t.user_id = c.recipient_id
            and t.status = 'ACTIVE')
        or exists (select 1 from game_players p
          where p.id = (c.payload->>'player_id')::uuid and p.status = 'ACTIVE')
        or exists (select 1 from game_sessions s
          where s.id = (c.payload->>'session_id')::uuid and s.status = 'VOTING')) as wanted
    from claimed c left join groups g on g.id = (c.payload->>'group_id')::uuid
    order by c.id`;

/** 쌓인 알림을 한 묶음 보낸다. 이미 끝난 차례, 나간 멤버, 알림을 끈 그룹, 하루가 지난 알림은 보내지 않는다. */
export async function sendPushes(sql: Sql, service: PushService, now: Date) {
  const items = await claim(sql, now);
  const wanted = items.filter((i) => i.wanted);
  const devices = wanted.length
    ? await sql<{ token: string; user_id: string }[]>`
      select token, user_id from device_tokens
      where user_id in ${sql([...new Set(wanted.map((i) => i.recipient_id))])}`
    : [];
  const messages = wanted.flatMap((item) =>
    devices.filter((d) => d.user_id === item.recipient_id).map((d) => ({
      item: item.id,
      push: {
        to: d.token,
        title: item.group_name ?? APP_NAME,
        body: item.payload.body,
        data: { url: item.payload.url ?? `took://groups/${item.payload.group_id}` },
      } satisfies PushMessage,
    }))
  );

  const outcomes = new Map<string, PushOutcome[]>();
  for (let i = 0; i < messages.length; i += BATCH) {
    const chunk = messages.slice(i, i + BATCH);
    let results: PushOutcome[];
    try {
      results = await service.send(chunk.map((m) => m.push));
    } catch (e) {
      console.error("push send failed", e);
      results = chunk.map(() => ({ error: "RequestFailed" }));
    }
    for (const [n, { item, push }] of chunk.entries()) {
      const result = results[n];
      outcomes.set(item, [...(outcomes.get(item) ?? []), result]);
      if (result.error === GONE) await forget(sql, push.to, now);
      else if (result.error) console.error("push rejected", item, result.error);
      else if (result.id) {
        await sql`
          insert into push_tickets (id, token, created_at) values (${result.id}, ${push.to}, ${now})
          on conflict do nothing`;
      }
    }
  }

  const count = { sent: 0, skipped: 0, retrying: 0, failed: 0 };
  for (const item of items) {
    const results = outcomes.get(item.id) ?? [];
    // 한 기기라도 받았으면 끝낸다. 다시 보내면 그 기기에 중복된다.
    if (results.some((r) => !r.error)) {
      count.sent++;
      await finish(sql, item.id, "SENT");
    } else if (results.every((r) => r.error === GONE)) { // 보낼 기기가 없는 경우를 포함한다
      count.skipped++;
      await finish(sql, item.id, "SKIPPED");
    } else if (item.attempts >= MAX_ATTEMPTS) {
      count.failed++;
      await finish(sql, item.id, "FAILED");
    } else count.retrying++;
  }
  return count;
}

const finish = (db: Db, id: string, status: string) =>
  db`update notification_outbox set status = ${status} where id = ${id}`;

/** 그 뒤에 다시 등록된 기기는 지우지 않는다. */
const forget = (db: Db, token: string, sentAt: Date) =>
  db`delete from device_tokens where token = ${token} and updated_at <= ${sentAt}`;

/** 15분이 지난 티켓의 영수증을 한 번 확인해 앱을 지운 기기를 정리한다. */
export async function checkReceipts(sql: Sql, service: PushService, now: Date) {
  const tickets = await sql<{ id: string; token: string; created_at: Date }[]>`
    select * from push_tickets where created_at <= ${new Date(now.getTime() - 15 * MINUTE)}
    order by created_at limit 1000`;
  if (!tickets.length) return;
  let receipts: Map<string, PushOutcome>;
  try {
    receipts = await service.receipts(tickets.map((t) => t.id));
  } catch (e) {
    console.error("push receipts failed", e);
    // Expo는 영수증을 하루만 보관한다.
    await sql`delete from push_tickets where created_at <= ${new Date(now.getTime() - DAY)}`;
    return;
  }
  for (const ticket of tickets) {
    const error = receipts.has(ticket.id) ? receipts.get(ticket.id)!.error : "NoReceipt";
    if (error === GONE) await forget(sql, ticket.token, ticket.created_at);
    else if (error) console.error("push not delivered", ticket.id, error);
  }
  await sql`delete from push_tickets where id in ${sql(tickets.map((t) => t.id))}`;
}
