-- 친구, 마이 페이지의 그림, 스토리, 친구 그려주기, 공지.
-- 기존 테이블에는 비어 있어도 되는 컬럼만 더하므로, 함수를 배포하기 전에 먼저 적용해도 그대로 돌아간다.

alter table profiles
  add column friend_code varchar(12) unique,              -- 친구가 되려고 알려 주는 코드. 처음 볼 때 만든다.
  add column notices_seen_at timestamptz;

-- 이 그룹에서 그린 내 그림을 메인에도 보일지. 끄면 그림마다 정한 것과 상관없이 모두 가린다.
alter table group_members add column on_home boolean not null default true;

-- 친구는 언제나 서로 친구다. 한 쌍에 한 줄만 두도록 작은 ID를 user_a에 둔다.
create table friendships (
  user_a uuid not null references profiles (id),
  user_b uuid not null references profiles (id),
  requested_by uuid not null references profiles (id),
  requested_at timestamptz not null,
  accepted_at timestamptz,                                -- NULL이면 아직 요청이다.
  primary key (user_a, user_b),
  constraint friendships_pair check (user_a < user_b and requested_by in (user_a, user_b))
);
create index on friendships (user_b);

-- 마이 페이지에 놓이는 그림 하나. 좋아요와 댓글은 그룹의 것과 따로다.
create table posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id),         -- 이 그림이 놓인 페이지의 주인
  -- RELAY, GAME: 끝난 릴레이와 게임에서 내가 그린 그림. 파일은 원래 자리의 것을 함께 쓴다.
  -- STORY: 스토리. PORTRAIT: 친구(drawn_by)가 그려 준 나. 주인만 본다.
  kind varchar(16) not null check (kind in ('RELAY', 'GAME', 'STORY', 'PORTRAIT')),
  turn_id uuid unique references turns (id),
  submission_id uuid unique references game_submissions (id),
  image_key text,
  drawn_by uuid references profiles (id),
  created_at timestamptz not null,
  shared boolean not null default true,                   -- 메인에도 보일지. 릴레이와 게임의 그림에만 쓴다.
  expires_at timestamptz,                                 -- 스토리가 사라지는 시각
  highlighted_at timestamptz,                             -- 하이라이트로 남긴 시각. 있으면 사라지지 않는다.
  constraint posts_source check (
    (kind = 'RELAY') = (turn_id is not null) and (kind = 'GAME') = (submission_id is not null)
    and (kind in ('STORY', 'PORTRAIT')) = (image_key is not null)
    and (kind = 'PORTRAIT') = (drawn_by is not null)
    and (kind = 'STORY') = (expires_at is not null)
    and (highlighted_at is null or kind = 'STORY')
  )
);
create index on posts (user_id, created_at desc);
create index on posts (expires_at) where kind = 'STORY' and highlighted_at is null;
create index on posts (drawn_by) where drawn_by is not null;

create table post_likes (
  post_id uuid not null references posts (id) on delete cascade,
  user_id uuid not null references profiles (id),
  created_at timestamptz not null,
  primary key (post_id, user_id)
);
create index on post_likes (user_id);

create table post_comments (
  id uuid primary key,                                    -- 앱이 만든다. 같은 요청을 다시 보내도 하나만 남는다.
  post_id uuid not null references posts (id) on delete cascade,
  user_id uuid not null references profiles (id),
  body varchar(200) not null,
  created_at timestamptz not null
);
create index on post_comments (post_id, created_at);
create index on post_comments (user_id);

-- 스토리를 본 사람
create table story_views (
  post_id uuid not null references posts (id) on delete cascade,
  user_id uuid not null references profiles (id),
  created_at timestamptz not null,
  primary key (post_id, user_id)
);
create index on story_views (user_id);

-- 운영자가 Studio에서 적는 공지. { "ko": "...", "en": "..." }처럼 언어마다 쓰고, 없는 언어는 영어나 한국어로 보인다.
create table notices (
  id uuid primary key default gen_random_uuid(),
  title jsonb not null check (title ? 'ko'),
  body jsonb not null check (body ? 'ko'),
  published_at timestamptz not null default now()         -- 미래로 적으면 그때부터 보인다.
);

do $$
declare t text;
begin
  foreach t in array array['friendships', 'posts', 'post_likes', 'post_comments', 'story_views', 'notices']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- 끝난 릴레이나 게임의 그림을 그린 사람의 페이지에 올린다. 함수가 끝날 때마다 부른다.
-- 4초 챌린지는 여럿이 이어 그린 선의 일부라 혼자 놓을 그림이 없다.
create function post_drawings(of_round uuid, of_session uuid) returns void
language sql set search_path = public as $$
  insert into posts (user_id, kind, turn_id, created_at)
  select t.user_id, 'RELAY', t.id, r.closed_at
  from rounds r join turns t on t.round_id = r.id join submissions s on s.turn_id = t.id
  join profiles p on p.id = t.user_id
  where r.id = of_round and r.status = 'COMPLETED' and s.kind = 'DRAWING' and p.deleted_at is null
  on conflict do nothing;
  insert into posts (user_id, kind, submission_id, created_at)
  select g.user_id, 'GAME', s.id, e.closed_at
  from game_sessions e join game_players g on g.session_id = e.id
  join game_submissions s on s.player_id = g.id join profiles p on p.id = g.user_id
  where e.id = of_session and e.closed_at is not null and s.image_key is not null
    and p.deleted_at is null
  on conflict do nothing;
$$;
revoke all on function post_drawings(uuid, uuid) from public, anon, authenticated;

-- 지금까지 그린 그림
select post_drawings(id, null) from rounds where status = 'COMPLETED';
select post_drawings(null, id) from game_sessions where closed_at is not null;
