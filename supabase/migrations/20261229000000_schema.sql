-- 툭! 핵심 스키마. 앱은 테이블에 직접 접근하지 않고 Edge Function `api`를 거친다.

create table profiles (
  id uuid primary key references auth.users (id),
  nickname varchar(20) not null,
  created_at timestamptz not null default now()
);

create table groups (
  id uuid primary key default gen_random_uuid(),
  name varchar(30) not null,
  owner_id uuid not null references profiles (id),
  join_code varchar(12) not null unique,
  next_prompt_seq integer not null,   -- 다음에 열 제시어 번호. 라운드가 완성될 때만 1 증가한다.
  next_open_at timestamptz,           -- 다음 라운드를 열 시각. 진행 중이거나 인원이 부족하면 NULL.
  created_at timestamptz not null
);
create index on groups (next_open_at);

create table group_members (
  group_id uuid not null references groups (id),
  user_id uuid not null references profiles (id),
  joined_at timestamptz not null,
  left_at timestamptz,
  primary key (group_id, user_id)
);
create index on group_members (user_id);

create table prompts (
  id integer generated always as identity primary key,
  seq integer unique,                 -- 배포할 때 붙는 순번. 모든 그룹이 이 순서대로 진행한다.
  text varchar(40) not null,
  normalized text generated always as (regexp_replace(lower(normalize(text, nfc)), '\s', '', 'g')) stored unique,
  difficulty varchar(16) not null check (difficulty in ('EASY', 'NORMAL')),
  aliases text[] not null default '{}',
  status varchar(16) not null default 'PENDING'
    check (status in ('PENDING', 'APPROVED', 'REJECTED', 'PUBLISHED')),
  created_at timestamptz not null default now(),
  constraint prompts_seq_iff_published check ((status = 'PUBLISHED') = (seq is not null))
);

create table rounds (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups (id),
  prompt_seq integer not null,
  prompt_text varchar(40) not null,   -- 이후 제시어를 고쳐도 기록이 바뀌지 않게 복사한다.
  aliases text[] not null,
  status varchar(16) not null check (status in ('IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  opened_at timestamptz not null,
  closed_at timestamptz,
  guessed_correctly boolean
);
create unique index rounds_one_open_per_group on rounds (group_id) where status = 'IN_PROGRESS';
create unique index rounds_prompt_once_per_group on rounds (group_id, prompt_seq) where status <> 'CANCELLED';

create table turns (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds (id),
  user_id uuid not null references profiles (id),
  position integer not null,
  role varchar(16) not null check (role in ('HINT', 'DRAW', 'DESCRIBE', 'GUESS')),
  status varchar(16) not null check (status in ('WAITING', 'ACTIVE', 'SUBMITTED', 'REMOVED')),
  input_kind varchar(16) check (input_kind in ('PROMPT', 'TEXT', 'DRAWING')),
  input_turn_id uuid references turns (id),   -- NULL이면 제시어를 본다.
  activated_at timestamptz,
  submitted_at timestamptz,
  unique (round_id, position),
  unique (round_id, user_id)
);
create unique index turns_one_active_per_round on turns (round_id) where status = 'ACTIVE';
create index on turns (user_id);

create table submissions (
  turn_id uuid primary key references turns (id),
  kind varchar(16) not null,
  body text,
  image_key text,
  content_hash varchar(64) not null,
  idempotency_key varchar(64) not null,
  created_at timestamptz not null,
  constraint submissions_body_or_image check (
    (kind = 'TEXT' and body is not null and image_key is null)
    or (kind = 'DRAWING' and body is null and image_key is not null)
  )
);

create table nudges (
  id uuid primary key default gen_random_uuid(),
  turn_id uuid not null references turns (id),
  sender_id uuid not null references profiles (id),
  created_at timestamptz not null
);
create index on nudges (turn_id, sender_id, created_at);

create table notification_outbox (
  id bigint generated always as identity primary key,
  event_key text not null unique,
  kind varchar(24) not null,
  recipient_id uuid not null references profiles (id),
  payload jsonb not null,
  status varchar(16) not null default 'PENDING',
  created_at timestamptz not null
);
create index on notification_outbox (status);

-- 한 줄짜리 운영 설정. Studio에서 고친다.
create table app_settings (
  only_row boolean primary key default true check (only_row),
  first_prompt_date date not null     -- 1번 제시어의 날짜(한국 기준). 출시할 때 출시일로 바꾼다.
);
insert into app_settings (first_prompt_date) values ('2026-12-28');

-- 정책 없이 RLS만 켜서 공개 키로 하는 접근을 모두 막는다. 함수는 테이블 소유자로 접속한다.
do $$
declare t text;
begin
  foreach t in array array['profiles', 'groups', 'group_members', 'prompts', 'rounds', 'turns',
    'submissions', 'nudges', 'notification_outbox', 'app_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- 승인된 제시어에 빈틈없는 다음 순번을 붙인다. Studio의 SQL Editor에서 실행한다.
create function publish_prompts() returns setof prompts
language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('took.publish'));
  return query
    update prompts p set seq = n.seq, status = 'PUBLISHED'
    from (
      select id, (select coalesce(max(seq), 0) from prompts) + row_number() over (order by id) as seq
      from prompts where status = 'APPROVED'
    ) n
    where p.id = n.id
    returning p.*;
end $$;
revoke all on function publish_prompts() from public, anon, authenticated;

-- 오늘 새로 만든 그룹과 가장 앞선 그룹 중 더 앞선 쪽 기준으로 남은 제시어 수.
create view prompt_stock with (security_invoker = true) as
select (select coalesce(max(seq), 0) from prompts)
  - greatest(
      (select coalesce(max(next_prompt_seq), 1) from groups),
      (now() at time zone 'Asia/Seoul')::date - first_prompt_date + 1,
      1
    ) + 1 as days_left
from app_settings;
revoke all on prompt_stock from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('drawings', 'drawings', false, 5242880, array['image/png']);
