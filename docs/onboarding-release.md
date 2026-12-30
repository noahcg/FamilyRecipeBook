# Onboarding verification and release

## Local walkthrough

Run `npm run preview:onboarding` from the web directory with ports 3100 and 3102 free. It creates a local production build with fixture settings and starts two loopback servers. Open [the scenario chooser](http://127.0.0.1:3102/preview). The chooser only runs in the test server. It is absent from the deployed application.

- Try **Email sign-in** with the prefilled sample address and code `123456`. The other choices simulate a session after sign-in. No mail, live push or payment service is involved.
- Try blank text, spaces and “Unnamed profile”. Then try a single character or a nickname. Create a private cookbook with the default title.
- Open **Interrupted join**, save a name and let the first attempt fail. Refresh the page to verify the saved name and retry. Open a shared link without joining and leave the page.
- Use **Admin** to check which accounts appear in each setup filter. Admin has read-only sample data. The local counts illustrate progress. Delivery, retries and rollback are exercised separately using the real migration and a fake push sender in `tests/onboarding.test.mjs` and `tests/onboardingSchema.test.mjs`.
- On iOS, launch a Debug simulator build with `--fixture-sign-in --fixture-onboarding`. Try the same names, change the title, expand Customize and create a cookbook. Use the native repository's README for its offline checks and the staging-only join and collection paths.

Use synthetic data. Switching scenarios replaces the active test session for that browser. Stop the preview before running the browser suite. Rebuild with the target environment before any deployment.

## Staging and production

1. Use separate Supabase projects, app URLs, signing keys, VAPID subscriptions and admin accounts. Stage the web and native forms together. Remove the old email-hook signup alert before enabling the new worker. Keep the auth mail hook configured. Verify the native build can repair a missing name before enforcing the new database rule.
2. Follow [migration history](migration-history.md) and [release procedures](../LAUNCH_RUNBOOK.md). Apply only the reviewed forward migration [054](../supabase/migrations/054_onboarding_completion.sql) to an environment already at 053. It preserves first sign-ins, subscriptions and grants. A web build without this migration cannot report setup accurately. Check the native app's existing grants and invitation RPC prerequisites in its README.
3. Keep `ONBOARDING_PUSH_ENABLED=false` until staging is ready. Configure admin subscriptions and VAPID as before. Set a fresh server-only `ONBOARDING_WORKER_SECRET` of at least 32 random characters. In that project's Supabase Vault, store the same value under `onboarding_worker_secret` and the full HTTPS endpoint ending in `/api/internal/onboarding-push` under `onboarding_worker_url`. Use the final origin without redirects. Keep secrets out of logs, client variables and migrations.
4. Enable Supabase Cron and pg_net, then run [the scheduler installation](../supabase/operations/schedule-onboarding-push.sql) as the database administrator. This is a deployment operation outside the migration sequence. It runs every minute and sends an authenticated POST only when work is due. This schedule is needed for iOS events and retries. Successful web actions also wake the worker after responding. An equivalent scheduler can POST to the same endpoint with a bearer secret.
5. Verify a request without the secret returns 401. With a subscribed test admin, set `ONBOARDING_PUSH_ENABLED=true` on the web server. Verify a new signup by email code, email link, Google, native email, each invitation type and a collection. Confirm no setup alert at any earlier step, one delivery per subscribed device on completion, and a protected detail page on tap. Use separate accounts and verify wrong-account, expired invite, offline and switch-account paths. Check mobile keyboards and screen readers. Compare existing access, account counts and first 50 ordering before and after the change.
6. Obtain production approval separately. Repeat the staged procedure with production-specific settings. Verify the native and web releases against the same migrated backend. Do not replay historical data or point staging workers at production.

## Delivery operations

The first qualifying transaction queues one row per device registered at that instant. A removed device or deleted account cancels its work. Repeated actions do not queue another signup. Each worker claims up to 20 rows with a five-minute lease and retries transient failures up to five total attempts. A stable notification tag helps collapse retries when a device accepts a push but the acknowledgement is lost.

Admin shows pending and failed counts. A rising pending count calls for checking the scheduler, endpoint availability, admin allowlist and worker configuration. To pause, set `ONBOARDING_PUSH_ENABLED=false` and pause the scheduled job. Pausing preserves queued work. Resuming processes the backlog. Keep the auth email hook silent for signups even if delivery is paused. Existing server-error notifications and manual device tests are independent.

For a read-only health check use only aggregates in an approved environment.

```sql
select status, count(*) as deliveries,
  min(next_attempt_at) filter (where status = 'pending') as oldest_due
from public.onboarding_push_deliveries group by status;

select count(*) as invalid_completed_names
from public.onboarding_completions c join public.profiles p on p.id = c.user_id
where public.normalized_profile_name(p.full_name) is null;
```
