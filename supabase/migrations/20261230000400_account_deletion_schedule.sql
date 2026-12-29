-- 하던 게임이 끝나기를 기다리는 그림이나 실패한 삭제가 있으면 10분마다 마저 지운다.
select cron.schedule('took-erase-accounts', '*/10 * * * *', $$
  select public.call_internal('/internal/erase-accounts')
  where exists (select 1 from public.profiles where deleted_at is not null and erased_at is null)
$$);
