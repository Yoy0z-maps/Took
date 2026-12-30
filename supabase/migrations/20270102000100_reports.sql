-- 신고. 신고한 내용은 베끼지 않고 어디에 있는지만 적는다. 새 표만 더하므로 함수보다 먼저 적용해도 된다.
create table reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references profiles (id),
  -- POST: 마이 페이지의 그림, 스토리, 그려 준 그림 / POST_COMMENT, COMMENT: 그림과 릴레이의 댓글
  -- TURN: 릴레이의 그림이나 글 / GAME: 게임의 그림 / PERSON: 닉네임과 프로필 사진
  kind varchar(16) not null
    check (kind in ('POST', 'POST_COMMENT', 'COMMENT', 'TURN', 'GAME', 'PERSON')),
  target_id uuid not null,
  target_user_id uuid not null references profiles (id),
  reason varchar(16) not null check (reason in ('SEXUAL', 'VIOLENCE', 'ABUSE', 'SPAM', 'OTHER')),
  note varchar(200) not null default '',                  -- 신고한 사람이 덧붙인 말. 처리하면 비운다.
  created_at timestamptz not null,
  announced_at timestamptz,                               -- 운영자에게 마지막으로 알린 시각
  closed_at timestamptz,
  outcome varchar(8) check (outcome in ('REMOVED', 'KEPT')),
  unique (reporter_id, kind, target_id),
  constraint reports_closed check ((closed_at is null) = (outcome is null))
);
create index on reports (kind, target_id);
create index on reports (target_user_id);
create index on reports (created_at) where closed_at is null;
alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
