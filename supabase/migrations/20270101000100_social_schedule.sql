-- 스토리는 24시간이 지나면 화면에서 사라지고, 하이라이트로 남기지 않은 것은 해가 바뀌면(한국 시간) 서버에서도 지운다.
-- 12월 31일에 올려 아직 24시간이 안 지난 것은 그 시간이 지난 뒤에 지운다. 지울 것이 있을 때만 부른다.
select cron.schedule('took-clear-stories', '*/10 * * * *', $$
  select public.call_internal('/internal/clear-stories')
  where exists (select 1 from public.posts
    where kind = 'STORY' and highlighted_at is null and expires_at <= now()
      and created_at < date_trunc('year', now(), 'Asia/Seoul'))
$$);
