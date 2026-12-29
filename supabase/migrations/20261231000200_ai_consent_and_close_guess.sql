-- 툭AI 동의를 거둔 사람과 아직 안내를 보지 않은 사람을 구별하고, 비슷한 답을 툭AI가 인정한 릴레이를 기록한다.
-- 기본값이 있어서 함수를 배포하기 전에 먼저 적용해도 그대로 돌아간다.
alter table profiles
  add column ai_withdrawn_at timestamptz,                 -- 동의했다가 거둔 시각. 다시 동의하면 비운다.
  add column ai_notice_version smallint not null default 1;  -- 보고 동의한 안내. 1은 그림만, 2부터 적은 답도 보낸다고 알렸다.
alter table rounds add column guess_close boolean not null default false;  -- 똑같지는 않지만 툭AI가 정답으로 인정했다.
