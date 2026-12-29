-- 새 게임의 예약 작업.

-- 열거나 넘길 게임, 할 LLM 일이 있을 때만 1분 안에 처리한다.
select cron.schedule('took-run-games', '* * * * *', $$
  select public.call_internal('/internal/run-games')
  where exists (select 1 from public.games_to_open(now()))
    or exists (select 1 from public.game_sessions_due(now()))
    or exists (select 1 from public.ai_jobs
      where status in ('PENDING', 'RUNNING') and next_attempt_at <= now())
$$);

-- 매일 04:00 KST에 남은 제시어를 세고, 모자란 게임만 새로 만든다.
select cron.schedule('took-stock-game-prompts', '0 19 * * *', $$
  select public.call_internal('/internal/stock-game-prompts')
$$);
