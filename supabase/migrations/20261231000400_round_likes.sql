-- 완성된 릴레이에 누르는 좋아요. 한 사람이 한 번만 누를 수 있다.
create table round_likes (
  round_id uuid not null references rounds (id),
  user_id uuid not null references profiles (id),
  created_at timestamptz not null,
  primary key (round_id, user_id)
);
create index on round_likes (user_id);
alter table round_likes enable row level security;
revoke all on round_likes from anon, authenticated;
