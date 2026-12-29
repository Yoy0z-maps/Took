-- 프로필 사진. 파일은 비공개 drawings 버킷의 avatars/<avatar_id>.png에 둔다.
-- 바꿀 때마다 새 ID를 쓰므로 앱이 오래 저장해 두어도 된다.
alter table profiles add column avatar_id uuid unique;
