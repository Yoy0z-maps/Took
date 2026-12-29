-- 계정 삭제. 친구들의 기록이 깨지지 않도록 profiles 행은 이름 없는 빈 껍데기로 남기고, 로그인 계정은 지운다.
alter table profiles drop constraint profiles_id_fkey;
alter table profiles
  add column deleted_at timestamptz,
  add column erased_at timestamptz;   -- 로그인 계정과 그림까지 모두 지운 시각
create index on profiles (deleted_at) where deleted_at is not null and erased_at is null;
