-- 오늘은 불참하기와 릴레이 댓글.

-- SKIPPED: 스스로 불참했다. 그룹을 나간 REMOVED와 달리 진행 상황에 "불참"으로 보인다.
alter table turns drop constraint turns_status_check;
alter table turns add constraint turns_status_check
  check (status in ('WAITING', 'ACTIVE', 'SUBMITTED', 'SKIPPED', 'REMOVED'));
-- 이 사람 없이는 릴레이를 끝낼 수 없을 때, 차례를 그대로 두고 이 시각까지 쉰다.
alter table turns add column rest_until timestamptz;

create table comments (
  id uuid primary key,                -- 앱이 만든다. 같은 요청을 다시 보내도 하나만 남는다.
  round_id uuid not null references rounds (id),
  user_id uuid not null references profiles (id),
  body varchar(200) not null,
  created_at timestamptz not null
);
create index on comments (round_id, created_at);
alter table comments enable row level security;
revoke all on comments from anon, authenticated;
