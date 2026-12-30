-- Optional deployment step after 054. Requires pg_cron, pg_net and two
-- environment-specific Vault values. Never embed the bearer token in SQL.
-- The scheduler only contacts the web worker when deliveries are due.
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'onboarding_worker_url'
      and decrypted_secret ~ '^https://[a-zA-Z0-9.-]+/api/internal/onboarding-push$')
    or not exists (select 1 from vault.decrypted_secrets where name = 'onboarding_worker_secret'
      and length(decrypted_secret) >= 32) then
    raise exception 'Configure the onboarding worker in Vault before scheduling.';
  end if;
end;
$$;

select cron.schedule('home-cooked-onboarding-push', '* * * * *', $job$
  select net.http_post(
    url := target.decrypted_secret,
    headers := jsonb_build_object('Authorization', 'Bearer ' || credential.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  from vault.decrypted_secrets target cross join vault.decrypted_secrets credential
  where target.name = 'onboarding_worker_url' and credential.name = 'onboarding_worker_secret'
    and target.decrypted_secret ~ '^https://[a-zA-Z0-9.-]+/api/internal/onboarding-push$'
    and length(credential.decrypted_secret) >= 32
    and exists (select 1 from public.onboarding_push_deliveries where status = 'pending' and next_attempt_at <= now());
$job$);
