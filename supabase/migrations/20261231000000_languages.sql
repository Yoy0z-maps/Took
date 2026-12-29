-- 여러 언어와 지역 시간. 기본값이 모두 한국어와 한국 시간이라, 함수를 배포하기 전에 먼저 적용해도 그대로 돌아간다.

alter table profiles add column language text not null default 'ko';   -- 알림을 받을 언어. 앱을 켤 때마다 맞춘다.
alter table groups add column time_zone text not null default 'Asia/Seoul';  -- 하루가 시작하고 끝나는 기준. 만든 사람의 지역이다.

-- 제시어 하나는 개념 하나다. 언어마다 { category, keyword, aliases, liar_hint, note }를 따로 쓴다.
-- 값이 null이면 그 언어로는 살릴 수 없는 개념이고, 키가 없으면 아직 쓰지 않은 것이다.
alter table prompts
  add column versions jsonb not null default '{}',   -- John이 승인해서 쓰는 것
  add column drafts jsonb not null default '{}',     -- 검수를 기다리는 것
  add column drafted_at timestamptz;
alter table game_prompts
  add column versions jsonb not null default '{}',
  add column drafts jsonb not null default '{}',
  add column drafted_at timestamptz;
-- 제시어를 고쳐도 기록이 바뀌지 않게 복사한다.
alter table rounds add column versions jsonb not null default '{}';
alter table game_sessions add column versions jsonb not null default '{}';

alter table game_ai_reviews
  alter column comment type varchar(240),
  add column comments jsonb not null default '{}';   -- 언어마다 따로 쓴 코멘트. comment는 예전 기록과 대비용이다.

-- 이 그룹이 90일 안에 같은 게임에서 쓰지 않았고, 그룹의 모든 언어로 볼 수 있는 제시어.
create or replace function unused_game_prompts(of_group uuid, of_mode text, at timestamptz) returns setof game_prompts
language sql stable set search_path = public as $$
  select p.* from game_prompts p
  where p.mode = of_mode and p.status = 'READY'
    and not exists (
      select 1 from game_sessions s
      where s.group_id = of_group and s.prompt_id = p.id and s.opened_at > at - interval '90 days')
    and not exists (
      select 1 from group_members m join profiles u on u.id = m.user_id
      where m.group_id = of_group and m.left_at is null and u.language <> 'ko'
        and jsonb_typeof(p.versions -> u.language) is distinct from 'object')
$$;

-- 지금 열어야 할 게임. 그룹 시간으로 09:00~18:00 사이에만 연다. 최소 인원은 함수의 domain/games.ts와 같아야 한다.
create or replace function games_to_open(at timestamptz) returns table (group_id uuid, mode text, round_date date)
language sql stable set search_path = public as $$
  select g.id, m.mode, l.local::date
  from groups g
  cross join lateral unnest(g.games) as m(mode)
  cross join lateral (select at at time zone g.time_zone as local) l
  where extract(hour from l.local) between 9 and 17
    and (select count(*) from group_members gm where gm.group_id = g.id and gm.left_at is null)
      >= case m.mode when 'LIAR' then 4 when 'BATTLE' then 3 else 2 end
    and not exists (select 1 from game_sessions s
      where s.group_id = g.id and s.mode = m.mode and s.round_date = l.local::date)
    and exists (select 1 from unused_game_prompts(g.id, m.mode, at))
$$;
