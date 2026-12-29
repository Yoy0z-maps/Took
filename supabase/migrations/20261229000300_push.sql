-- 푸시 발송. notification_outbox에 쌓인 알림을 api의 /internal/send-pushes가 보낸다.

create table device_tokens (
  token text primary key,             -- Expo 푸시 토큰. 한 기기는 마지막에 로그인한 사람의 것이다.
  user_id uuid not null references profiles (id),
  updated_at timestamptz not null
);
create index on device_tokens (user_id);

alter table notification_outbox
  add column attempts integer not null default 0,
  add column next_attempt_at timestamptz,
  add constraint notification_outbox_status
    check (status in ('PENDING', 'SENT', 'SKIPPED', 'FAILED'));
update notification_outbox set next_attempt_at = created_at;
alter table notification_outbox alter column next_attempt_at set not null;
drop index notification_outbox_status_idx;
create index on notification_outbox (next_attempt_at) where status = 'PENDING';

-- Expo가 접수한 알림. 15분 뒤 영수증을 확인하고 지운다.
create table push_tickets (
  id text primary key,
  token text not null,
  created_at timestamptz not null
);
create index on push_tickets (created_at);

alter table device_tokens enable row level security;
alter table push_tickets enable row level security;
revoke all on device_tokens, push_tickets from anon, authenticated;
