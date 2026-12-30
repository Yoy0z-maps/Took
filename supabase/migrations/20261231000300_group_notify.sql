-- 그룹마다 알림을 켜고 끈다. 처음에는 모두 켜져 있다.
-- 기본값이 있어서 함수를 배포하기 전에 먼저 적용해도 그대로 돌아간다.
alter table group_members add column notify boolean not null default true;
