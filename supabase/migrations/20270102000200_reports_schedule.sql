-- 새 신고를 1분 안에 디스코드로 알린다. 처리하지 않은 신고는 하루에 한 번 다시 알린다.
select cron.schedule('took-announce-reports', '* * * * *', $$
  select public.call_internal('/internal/announce-reports')
  where exists (select 1 from public.reports where closed_at is null
    and (announced_at is null or announced_at <= now() - interval '1 day'))
$$);
