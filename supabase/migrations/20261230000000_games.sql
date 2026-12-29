-- 새 게임 세 가지: 그림 대결(BATTLE), 4초 챌린지(CHALLENGE), 라이어 게임(LIAR).
-- 기존 테이블에는 기본값이 있는 컬럼만 더하므로, 함수를 배포하기 전에 먼저 적용해도 릴레이는 그대로 돌아간다.

alter table groups
  add column games varchar(16)[] not null default '{}',   -- 방장이 켠 게임. 매일 09:00에 열린다.
  add column ai_judge boolean not null default true,
  add constraint groups_games check (games <@ array['BATTLE', 'CHALLENGE', 'LIAR']::varchar[]);

alter table profiles
  add column terms_version integer,                       -- 마지막으로 동의한 약관. NULL이면 아직 묻지 않았다.
  add column terms_agreed_at timestamptz,
  add column ai_consent boolean not null default false,   -- 내 그림을 OpenAI(국외)에 보내도 되는가. 선택 동의.
  add column ai_consent_at timestamptz;                   -- 마지막으로 켜거나 끈 시각

alter table app_settings
  add column game_review_sent_at timestamptz;             -- 검수할 제시어를 디스코드로 마지막에 알린 시각

create table game_prompts (
  id uuid primary key default gen_random_uuid(),
  mode varchar(16) not null check (mode in ('BATTLE', 'CHALLENGE', 'LIAR')),
  category varchar(20) not null,
  keyword varchar(40) not null,
  normalized text generated always as (regexp_replace(lower(normalize(keyword, nfc)), '\s', '', 'g')) stored,
  liar_hint varchar(100),
  difficulty varchar(16) not null check (difficulty in ('EASY', 'NORMAL')),
  hint_difficulty varchar(16) check (hint_difficulty in ('EASY', 'MEDIUM', 'HARD')),
  -- 자동 검사를 통과하면 PENDING, John이 승인하면 READY. READY만 게임에 쓴다.
  status varchar(16) not null check (status in ('PENDING', 'READY', 'REJECTED', 'DISABLED')),
  reject_reason text,                                     -- 자동 검사에서 걸린 이유
  model varchar(60) not null,
  prompt_version integer not null,
  job_key text not null,
  created_at timestamptz not null default now(),
  unique (mode, normalized),
  constraint game_prompts_hint check (
    (mode = 'LIAR') = (liar_hint is not null) and (mode = 'LIAR') = (hint_difficulty is not null)
  )
);

create table game_sessions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups (id),
  mode varchar(16) not null check (mode in ('BATTLE', 'CHALLENGE', 'LIAR')),
  round_date date not null,                               -- 한국 날짜
  prompt_id uuid not null references game_prompts (id),
  category varchar(20) not null,                          -- 제시어를 고쳐도 기록이 바뀌지 않게 복사한다.
  keyword varchar(40) not null,
  liar_hint varchar(100),
  ai_judge boolean not null,
  status varchar(16) not null default 'OPEN' check (status in ('OPEN', 'VOTING', 'COMPLETED', 'INCOMPLETE')),
  opened_at timestamptz not null,
  submit_deadline timestamptz not null,
  vote_deadline timestamptz,                              -- 4초 챌린지는 투표가 없다.
  closed_at timestamptz,
  liar_caught boolean,
  unique (group_id, mode, round_date),
  constraint game_sessions_closed check ((status in ('COMPLETED', 'INCOMPLETE')) = (closed_at is not null))
);

-- 참가자 한 명의 한 번뿐인 그리기. 4초 챌린지는 position 순서로 한 명씩 ACTIVE가 된다.
create table game_players (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references game_sessions (id),
  user_id uuid not null references profiles (id),
  role varchar(16) not null check (role in ('ARTIST', 'CITIZEN', 'LIAR')),
  position integer not null,
  status varchar(16) not null check (status in ('WAITING', 'ACTIVE', 'SUBMITTED', 'SKIPPED')),
  turn_deadline timestamptz,
  started_at timestamptz,
  submit_by timestamptz,                                  -- 시작한 그림을 받아 주는 마지막 시각
  unique (session_id, user_id),
  unique (session_id, position)
);
create unique index game_players_one_liar on game_players (session_id) where role = 'LIAR';
create index on game_players (user_id);

-- 투표 후보의 ID는 작성자를 알 수 없는 무작위 값이다.
create table game_submissions (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null unique references game_players (id),
  image_key text,
  strokes jsonb,
  content_hash varchar(64) not null,
  created_at timestamptz not null,
  constraint game_submissions_one_kind check ((image_key is null) <> (strokes is null))
);

create table game_votes (
  session_id uuid not null references game_sessions (id),
  voter_id uuid not null references game_players (id),
  submission_id uuid not null references game_submissions (id),
  created_at timestamptz not null,
  primary key (session_id, voter_id)
);

-- 툭AI의 평가. 그림 대결은 고른 그림(1표), 4초 챌린지는 점수. 사람 표와 섞이지 않게 따로 둔다.
create table game_ai_reviews (
  session_id uuid primary key references game_sessions (id),
  submission_id uuid references game_submissions (id),
  score integer check (score between 0 and 100),
  comment varchar(120) not null,
  model varchar(60) not null,
  rubric_version integer not null,
  created_at timestamptz not null,
  constraint game_ai_reviews_one_kind check ((submission_id is null) <> (score is null))
);

-- LLM을 부르는 일. job_key가 같은 일은 하나만 생긴다.
create table ai_jobs (
  job_key text primary key,                               -- judge:<세션 ID> 또는 prompts:<모드>:<날짜>
  status varchar(16) not null default 'PENDING'
    check (status in ('PENDING', 'RUNNING', 'SUCCEEDED', 'SKIPPED', 'FAILED')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null,
  last_error text,
  updated_at timestamptz not null
);
create index on ai_jobs (next_attempt_at) where status in ('PENDING', 'RUNNING');

-- 신고, 공유 시도, 만족도. 게임 진행에는 쓰지 않는다.
create table game_feedback (
  session_id uuid not null references game_sessions (id),
  user_id uuid not null references profiles (id),
  kind varchar(16) not null check (kind in ('REPORT', 'SHARE', 'AI', 'HINT')),
  value varchar(60) not null,
  created_at timestamptz not null,
  primary key (session_id, user_id, kind, value)
);

do $$
declare t text;
begin
  foreach t in array array['game_prompts', 'game_sessions', 'game_players', 'game_submissions',
    'game_votes', 'game_ai_reviews', 'ai_jobs', 'game_feedback']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- 이 그룹이 90일 안에 같은 게임에서 쓰지 않은 제시어.
create function unused_game_prompts(of_group uuid, of_mode text, at timestamptz) returns setof game_prompts
language sql stable set search_path = public as $$
  select p.* from game_prompts p
  where p.mode = of_mode and p.status = 'READY' and not exists (
    select 1 from game_sessions s
    where s.group_id = of_group and s.prompt_id = p.id and s.opened_at > at - interval '90 days')
$$;

-- 지금 열어야 할 게임. 09:00~18:00 사이에만 연다. 최소 인원은 함수의 domain/games.ts와 같아야 한다.
create function games_to_open(at timestamptz) returns table (group_id uuid, mode text, round_date date)
language sql stable set search_path = public as $$
  select g.id, m.mode, l.local::date
  from groups g
  cross join lateral unnest(g.games) as m(mode)
  cross join (select at at time zone 'Asia/Seoul' as local) l
  where extract(hour from l.local) between 9 and 17
    and (select count(*) from group_members gm where gm.group_id = g.id and gm.left_at is null)
      >= case m.mode when 'LIAR' then 4 when 'BATTLE' then 3 else 2 end
    and not exists (select 1 from game_sessions s
      where s.group_id = g.id and s.mode = m.mode and s.round_date = l.local::date)
    and exists (select 1 from unused_game_prompts(g.id, m.mode, at))
$$;

-- 시간이 지나 다음 단계로 넘겨야 할 세션.
create function game_sessions_due(at timestamptz) returns table (session_id uuid, group_id uuid)
language sql stable set search_path = public as $$
  select s.id, s.group_id from game_sessions s
  where (s.status = 'VOTING' and s.vote_deadline <= at)
    or (s.status = 'OPEN' and (s.submit_deadline <= at or exists (
      select 1 from game_players p where p.session_id = s.id and p.status = 'ACTIVE'
        and coalesce(p.submit_by, p.turn_deadline) <= at)))
$$;

revoke all on function unused_game_prompts(uuid, text, timestamptz), games_to_open(timestamptz),
  game_sessions_due(timestamptz) from public, anon, authenticated;

-- 운영자가 Studio에서 보는 게임별 지표.
create view game_metrics with (security_invoker = true) as
select s.mode,
  count(*) as sessions,
  count(*) filter (where s.status = 'COMPLETED') as completed,
  round(avg(p.submitted::numeric / p.players), 3) as participation,
  count(*) filter (where s.liar_caught) as liar_caught,
  count(*) filter (where j.status is not null) as ai_requested,
  count(*) filter (where j.status = 'SUCCEEDED') as ai_succeeded,
  count(*) filter (where exists (
    select 1 from game_feedback f where f.session_id = s.id and f.kind = 'SHARE')) as shared
from game_sessions s
join lateral (
  select count(*) as players, count(*) filter (where status = 'SUBMITTED') as submitted
  from game_players where session_id = s.id
) p on true
left join ai_jobs j on j.job_key = 'judge:' || s.id
where s.closed_at is not null
group by s.mode;
revoke all on game_metrics from anon, authenticated;
