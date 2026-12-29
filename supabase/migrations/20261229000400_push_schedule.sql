-- 보낼 알림이나 확인할 영수증이 있을 때만 1분 안에 처리한다.
select cron.schedule('took-send-pushes', '* * * * *', $$
  select public.call_internal('/internal/send-pushes')
  where exists (
      select 1 from public.notification_outbox where status = 'PENDING' and next_attempt_at <= now()
    )
    or exists (select 1 from public.push_tickets where created_at <= now() - interval '15 minutes')
$$);
