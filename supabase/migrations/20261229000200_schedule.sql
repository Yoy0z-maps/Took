-- 예약 작업. Vault에 took_api_url과 took_cron_secret이 있을 때만 함수를 부른다.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create function call_internal(path text) returns void
language sql set search_path = public as $$
  select net.http_post(
    url := u.decrypted_secret || path,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
  from vault.decrypted_secrets u, vault.decrypted_secrets s
  where u.name = 'took_api_url' and s.name = 'took_cron_secret';
$$;
revoke all on function call_internal(text) from public, anon, authenticated;

-- 열 라운드가 있을 때만 1분 안에 연다.
select cron.schedule('took-open-rounds', '* * * * *', $$
  select public.call_internal('/internal/open-rounds')
  where exists (
    select 1 from public.groups g join public.prompts p on p.seq = g.next_prompt_seq
    where g.next_open_at <= now()
  )
$$);

-- 매주 월요일 10:00 KST에 다음 7개를 만들어 검수 대기에 넣는다.
select cron.schedule('took-generate-prompts', '0 1 * * 1', $$
  select public.call_internal('/internal/generate-prompts')
$$);
