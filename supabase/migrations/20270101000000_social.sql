-- 친구.
-- 기존 테이블에는 비어 있어도 되는 컬럼만 더하므로, 함수를 배포하기 전에 먼저 적용해도 그대로 돌아간다.

alter table profiles
  add column friend_code varchar(12) unique;              -- 친구가 되려고 알려 주는 코드. 처음 볼 때 만든다.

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

do $$
declare t text;
begin
  foreach t in array array['friendships']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
