import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { schemaFixture } from './schemaFixture.mjs';

test('onboarding completes once, on an explicit first success', async t => {
  const existing = randomUUID(), repair = randomUUID(), dormant = randomUUID();
  async function beforeMigration(db, file) {
    if (file !== '054_onboarding_completion.sql') return;
    for (const id of [existing, repair, dormant]) {
      await db.query(`insert into auth.users(id,email,created_at,email_confirmed_at,raw_user_meta_data)
        values ($1,$2,now()-interval '1 day',now(),$3)`,
      [id, `${id}@example.com`, id === repair ? {} : { full_name: 'Existing' }]);
    }
    await db.exec("select set_config('request.jwt.claim.role','service_role',false)");
    await db.query(`update profiles set requires_profile_name=false, moderation_upload_restricted=true,
      avatar_url='https://example.invalid/storage/v1/object/public/avatars/legacy.webp' where id=$1`, [repair]);
    await db.exec("select set_config('request.jwt.claim.role','',false)");
    await db.query('update billing_accounts set grandfathered_plus=true where user_id=$1', [repair]);
    await db.query("insert into recipe_books(title,owner_id) values ('One',$1),('Two',$2)", [existing, repair]);
    await db.query(`insert into admin_push_subscriptions(user_id,endpoint,p256dh,auth)
      values ($1,'https://example.invalid/1','fixture','fixture'),($1,'https://example.invalid/2','fixture','fixture')`, [existing]);
  }
  const { db, as, user } = await schemaFixture(t, { beforeMigration });
  const service = fn => as(null, fn, 'service_role');
  const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
  const completed = id => rows('select method,completed_at from onboarding_completions where user_id=$1', id);
  const selfStatus = id => as(id, async () => (await rows('select has_completed_onboarding() as complete'))[0].complete);
  const deliveries = id => rows('select * from onboarding_push_deliveries where user_id=$1', id);
  const rename = (id, name) => as(id, () => rows('update profiles set full_name=$2 where id=$1 returning full_name', id, name));
  const create = (id, request = randomUUID()) => rows(
    "insert into recipe_books(owner_id,title,creation_token) values ($1,'My cookbook',$2)", id, request);
  const claim = () => service(() => rows('select * from claim_onboarding_pushes()'));
  const finish = (row, result) => service(async () => (await rows(
    'select finish_onboarding_push($1,$2,$3,$4) as accepted',
    row.user_id, row.subscription_id, row.lease_id, result))[0].accepted);

  await t.test('backfill, legacy name repair and a later finish never replay old signups', async () => {
    const historical = [{ method: 'historical', completed_at: null }];
    assert.deepEqual(await completed(existing), historical);
    assert.equal(await selfStatus(existing), true);
    assert.equal(await selfStatus(repair), false);
    await assert.rejects(selfStatus(null), /permission denied/);
    assert.deepEqual(await completed(repair), []);
    assert.deepEqual(await completed(dormant), []);
    const [profile] = await rows(`select full_name,requires_profile_name,grandfathered_plus,moderation_upload_restricted,avatar_url
      from profiles p join billing_accounts b on b.user_id=p.id where p.id=$1`, repair);
    assert.deepEqual(profile, {
      full_name: null, requires_profile_name: true, grandfathered_plus: true, moderation_upload_restricted: true,
      avatar_url: 'https://example.invalid/storage/v1/object/public/avatars/legacy.webp',
    });
    await rename(repair, 'Pat');
    assert.deepEqual(await completed(repair), historical);
    assert.equal(await selfStatus(repair), true);
    await as(dormant, () => create(dormant));
    assert.deepEqual(await completed(dormant), historical);
    assert.deepEqual(await claim(), []);
  });

  await t.test('name and verification are required on native and web writes, including provider names', async () => {
    const blank = await user({ full_name: 'UnNaMeD\u200B Profile' });
    const unverified = await user({ name: 'Test' }, false);
    const provider = await user({ full_name: [], name: '  Léa  ' });
    const profile = async id => (await rows('select full_name from profiles where id=$1', id))[0].full_name;
    assert.equal(await profile(blank), null);
    assert.equal(await profile(provider), 'Léa');
    for (const invalid of [null, '', '   ', '\u00a0\u200B\u034F\uFE0F', '\u3164', 'UNNAMED   profile', 'Un\u200dnamedProfile',
      '\u2800', '\uFFF0\uFFF8', '\u{1BCA0}\u{1BCA3}', '\u{1D173}\u{1D17A}',
      '\u{E0000}\u{E007F}\u{E0100}\u{E01EF}\u{E0FFF}', 'Unnamed\u{E0061}\u2800profile',
      'line\nbreak', 'bad\u009F', 'a'.repeat(101)]) {
      await assert.rejects(rename(blank, invalid), /name or nickname/);
    }
    await assert.rejects(as(blank, () => rows('update profiles set requires_profile_name=false where id=$1', blank)), /name or nickname/);
    for (const [id, reason] of [[blank, /name or nickname/], [unverified, /Verify your email/]]) {
      await assert.rejects(as(id, () => create(id)), reason);
      await assert.rejects(service(() => create(id)), reason);
      assert.deepEqual(await rows('select id from recipe_books where owner_id=$1', id), []);
      assert.deepEqual(await completed(id), []);
    }
    for (const valid of ["O’Neil", '雪', 'A', '𐐀'.repeat(100), 'مریم‌جان', '雪\u{E0100}', '⠁']) {
      assert.deepEqual(await rename(blank, '  ' + valid + '  '), [{ full_name: valid }]);
    }
    await assert.rejects(rename(blank, null), /name or nickname/);
    await assert.rejects(as(blank, () => create(provider)), /row-level security/);
    assert.deepEqual(await completed(blank), []);
    assert.deepEqual(await completed(provider), []);
    assert.deepEqual(await claim(), []);
  });

  await t.test('ordinary clients cannot manufacture setup, bypass the RPCs, or read push work', async () => {
    for (const actor of [await user(), null]) {
      await as(actor, async () => {
        for (const table of ['onboarding_config', 'onboarding_completions', 'onboarding_push_deliveries']) {
          assert.deepEqual(await rows(`select * from ${table}`), []);
        }
        await assert.rejects(rows("insert into onboarding_completions(user_id,method) values ($1,'historical')", actor || repair), /row-level security/);
        for (const call of ["record_onboarding_completion(null,'created')", 'apply_book_invitation(null)',
          'apply_book_invitation_link(null)', 'apply_official_collection(null)', 'claim_onboarding_pushes()',
          "finish_onboarding_push(null,null,null,'sent')"]) {
          await assert.rejects(rows('select ' + call), /permission denied/);
        }
      });
    }
  });

  await t.test('one event survives a lost response, later rename, leaving and recreating a book', async () => {
    const id = await user(), request = randomUUID();
    await service(() => create(id, request));
    const [event] = await completed(id);
    assert.equal(event.method, 'created');
    assert.ok(event.completed_at);
    await assert.rejects(service(() => create(id, request)), /COOKBOOK_LIMIT_REACHED|duplicate key/);
    await rename(id, 'Another name');
    await assert.rejects(rename(id, 'Unnamed profile'), /name or nickname/);
    await db.query('delete from recipe_books where owner_id=$1', [id]);
    assert.equal(await selfStatus(id), true);
    await as(id, () => create(id));
    assert.deepEqual(await completed(id), [event]);
    assert.equal((await deliveries(id)).length, 2);
  });

  await t.test('device claims are exclusive and stale leases cannot replay completed work', async () => {
    const [sent, pending] = await claim();
    assert.equal(sent.admin_id, existing);
    assert.equal(sent.attempt, 1);
    assert.deepEqual(await claim(), []);
    assert.equal(await finish(sent, 'sent'), true);
    assert.equal(await finish(sent, 'retry'), false);
    assert.equal(await finish(pending, 'retry'), true);
    assert.deepEqual(await claim(), []);
    const advance = () => db.exec("update onboarding_push_deliveries set next_attempt_at = now()-interval '1 minute' where status='pending'");
    await advance();
    const [retry] = await claim();
    assert.equal(retry.subscription_id, pending.subscription_id);
    assert.equal(retry.attempt, 2);
    // Simulate interruption before a worker could acknowledge delivery.
    await advance();
    const [recovered] = await claim();
    assert.equal(recovered.attempt, 3);
    assert.equal(await finish(retry, 'sent'), false);
    assert.equal(await finish(recovered, 'retry'), true);
    for (const attempt of [4,5]) {
      await advance();
      const [next] = await claim();
      assert.equal(next.attempt, attempt);
      assert.equal(await finish(next, 'retry'), true);
    }
    assert.deepEqual(await claim(), []);
    assert.deepEqual((await deliveries(sent.user_id)).map(d => d.status).sort(), ['failed','sent']);
  });

  await t.test('only intentional cookbook creation and valid invitation acceptance count', async () => {
    const keeper = await user(), passive = await user(), recipient = await user({}), other = await user();
    await db.query("update billing_accounts set status='active',plan='plus' where user_id=$1", [keeper]);
    const book = randomUUID();
    await as(keeper, () => rows("insert into recipe_books(id,owner_id,title,sharing_enabled) values ($1,$2,'Native',true)", book, keeper));
    assert.equal((await completed(keeper))[0].method, 'created');
    await as(keeper, () => rows("insert into book_members(book_id,user_id,role) values ($1,$2,'family')", book, passive));
    assert.deepEqual(await completed(passive), []);
    const token = randomUUID();
    await rows(`insert into book_invitations(book_id,invited_by,email,token,role,expires_at)
      values ($1,$2,$3,$4,'contributor',now()+interval '1 day')`, book, keeper, recipient + '@example.com', token);
    const accept = who => as(who, () => rows('select accept_book_invitation($1)', token));
    await assert.rejects(accept(other), /email address/);
    await assert.rejects(accept(recipient), /name or nickname/);
    assert.deepEqual(await rows('select accepted_at from book_invitations where token=$1', token), [{ accepted_at: null }]);
    assert.deepEqual(await rows('select role from book_members where user_id=$1', recipient), []);
    assert.deepEqual(await completed(recipient), []);
    await rename(recipient, 'Cook');
    await accept(recipient);
    assert.equal((await completed(recipient))[0].method, 'joined');
    assert.equal((await deliveries(recipient)).length, 2);
    for (const kind of ['single', 'group']) {
      const id = await user({});
      const [link] = await rows(`insert into book_invitation_links(book_id,role,invited_by,link_type)
        values ($1,'family',$2,$3) returning token`, book, keeper, kind);
      const join = () => as(id, () => rows('select accept_book_invitation_link($1)', link.token));
      await assert.rejects(join(), /name or nickname/);
      assert.deepEqual(await completed(id), []);
      await rename(id, 'Reader');
      await join();
      if (kind === 'group') await join();
      assert.equal((await completed(id))[0].method, 'joined');
      assert.equal((await deliveries(id)).length, 2);
    }
  });

  await t.test('collection-only readers finish on a successful add, independent of later removals', async () => {
    const publisher = await user(), reader = await user({});
    const book = randomUUID();
    await rows("insert into recipe_books(id,owner_id,title) values ($1,$2,'Source')", book, publisher);
    const [collection] = await rows(`insert into official_collections(book_id,publisher_id,slug,title,description,cover_style)
      values ($1,$2,'fixture','Recipes','Collection','#FFFFFF') returning id`, book, publisher);
    const add = () => as(reader, () => rows('select join_official_collection($1)', collection.id));
    await assert.rejects(add(), /no longer available/);
    await rows('update official_collections set published=true where id=$1', collection.id);
    await assert.rejects(add(), /name or nickname/);
    assert.deepEqual(await rows('select * from official_collection_readers where user_id=$1', reader), []);
    await rename(reader, 'Reader');
    assert.deepEqual(await completed(reader), []);
    await add();
    assert.equal((await completed(reader))[0].method, 'collection');
    await as(reader, () => rows('delete from official_collection_readers where user_id=$1', reader));
    await add();
    assert.equal((await deliveries(reader)).length, 2);
    const [expired] = await claim();
    assert.equal(await finish(expired, 'expired'), true);
    assert.deepEqual(await rows('select * from admin_push_subscriptions where id=$1', expired.subscription_id), []);
    assert.equal((await deliveries(reader)).length, 1);
  });
});
