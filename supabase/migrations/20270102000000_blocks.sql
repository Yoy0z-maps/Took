-- 차단. 새 표만 더하므로 함수보다 먼저 적용해도 된다.
create table blocks (
  blocker_id uuid not null references profiles (id),
  blocked_id uuid not null references profiles (id),
  created_at timestamptz not null,
  primary key (blocker_id, blocked_id),
  constraint blocks_not_self check (blocker_id <> blocked_id)
);
create index on blocks (blocked_id);
alter table public.blocks enable row level security;
revoke all on public.blocks from anon, authenticated;
