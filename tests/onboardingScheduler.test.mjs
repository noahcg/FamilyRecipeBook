import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { schemaFixture } from './schemaFixture.mjs';

test('scheduled native signup delivery with only the explicit database grants', async t => {
  const { db, as, user } = await schemaFixture(t, { grantAll: false });
  const schedule = await readFile(new URL('../supabase/operations/schedule-onboarding-push.sql', import.meta.url), 'utf8');
  // Capture the scheduled query and execute it against a mock Vault + pg_net.
  // No HTTP requests, extension installation or real secrets are involved.
  await db.exec(`
    create schema vault;
    create table vault.decrypted_secrets(name text primary key, decrypted_secret text);
    create schema cron;
    create table cron.jobs(name text primary key, schedule text, command text);
    create function cron.schedule(text,text,text) returns bigint language sql as $$
      insert into cron.jobs values ($1,$2,$3) returning 1::bigint;
    $$;
    create schema net;
    create table net.requests(url text, body jsonb, headers jsonb, timeout_ms integer);
    create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds integer)
    returns bigint language sql as $$
      insert into net.requests values ($1,$2,$3,$4) returning 1::bigint;
    $$;
  `);
  await assert.rejects(db.exec(schedule), /Configure the onboarding worker/);
  const url = 'https://example.invalid/api/internal/onboarding-push';
  await db.query(`insert into vault.decrypted_secrets values ('onboarding_worker_url',$1),
    ('onboarding_worker_secret',repeat('x',32))`, [url.replace('https:', 'http:')]);
  await assert.rejects(db.exec(schedule), /Configure the onboarding worker/);
  await db.query("update vault.decrypted_secrets set decrypted_secret=$1 where name='onboarding_worker_url'", [url]);
  await db.exec(schedule);
  const [job] = (await db.query('select * from cron.jobs')).rows;
  assert.equal(job.schedule, '* * * * *');
  const tick = async () => (await db.query(job.command)).rows.length;
  assert.equal(await tick(), 0);

  const admin = await user(), id = await user({}), token = randomUUID();
  await db.query(`insert into admin_push_subscriptions(user_id,endpoint,p256dh,auth)
    values ($1,'https://example.invalid/device','fixture','fixture')`, [admin]);
  await as(id, async () => {
    await assert.rejects(db.query('select * from onboarding_completions'), /permission denied/);
    await assert.rejects(db.query('select * from onboarding_push_deliveries'), /permission denied/);
    const saved = await db.query("update profiles set full_name='Cook' where id=$1 returning full_name", [id]);
    assert.deepEqual(saved.rows, [{ full_name: 'Cook' }]);
    assert.deepEqual((await db.query('select full_name from profiles where id=$1', [admin])).rows, []);
    assert.deepEqual((await db.query('select has_completed_onboarding() as done')).rows, [{ done: false }]);
  });
  assert.equal(await tick(), 0);
  await as(id, async () => {
    // Match iOS return=minimal followed by a token lookup under membership RLS.
    await db.query(`insert into recipe_books(owner_id,title,description,creation_token,cover_style,sharing_enabled,icon)
      values ($1,'Kitchen','',$2,'sage',false,'bowl')`, [id, token]);
    const books = await db.query(`select id,title,description,cover_style,sharing_enabled from recipe_books
      where owner_id=$1 and creation_token=$2`, [id, token]);
    assert.equal(books.rows[0].title, 'Kitchen');
    assert.deepEqual((await db.query('select has_completed_onboarding() as done')).rows, [{ done: true }]);
  });
  // A missing or short secret after rotation must not produce an HTTP attempt.
  await db.exec("update vault.decrypted_secrets set decrypted_secret='short' where name='onboarding_worker_secret'");
  assert.equal(await tick(), 0);
  await db.exec("update vault.decrypted_secrets set decrypted_secret=repeat('y',36) where name='onboarding_worker_secret'");
  assert.equal(await tick(), 1);
  assert.deepEqual((await db.query('select * from net.requests')).rows, [{
    url, body: {}, headers: { Authorization: 'Bearer ' + 'y'.repeat(36) }, timeout_ms: 30000,
  }]);
  const service = fn => as(null, fn, 'service_role');
  const [claim] = (await service(() => db.query('select * from claim_onboarding_pushes(20)'))).rows;
  assert.equal(claim.user_id, id);
  assert.equal(await tick(), 0);
  await service(() => db.query("select finish_onboarding_push($1,$2,$3,'sent')", [id, claim.subscription_id, claim.lease_id]));
  assert.equal(await tick(), 0);
});
