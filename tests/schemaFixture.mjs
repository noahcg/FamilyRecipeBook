import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';

// These tests run all committed migrations in isolated, in-memory PostgreSQL.
// A pre-migration hook allows upgrade tests with existing synthetic accounts.
export async function schemaFixture(t, { beforeMigration, grantAll = true } = {}) {
  const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,created_at timestamptz not null default now(),email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),current_user::text) $$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,owner uuid);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
    grant usage on schema auth,storage to anon,authenticated,service_role;
  `);
  const dir = new URL('../supabase/migrations/',import.meta.url);
  const files = (await readdir(dir)).filter(f=>f.endsWith('.sql')).sort();
  for (const file of files) {
    if (beforeMigration) await beforeMigration(db, file);
    const sql=(await readFile(new URL(file,dir),'utf8')).replace('create extension if not exists "pgcrypto";','');
    try { await db.exec(sql); } catch(error) { throw new Error(`Migration ${file}: ${error.message}`,{cause:error}); }
  }
  await db.exec('grant usage on schema public to anon,authenticated,service_role;');
  if (grantAll) {
    // Confirm RLS protects app data even with permissive default table grants.
    await db.exec('grant select,insert,update,delete on all tables in schema public,storage to anon,authenticated,service_role;');
  }
  async function user(metadata = { full_name: 'Test Cook' }, confirmed = true) {
    const id = randomUUID();
    await db.query(
      'insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values ($1,$2,case when $3 then now() end,$4)',
      [id, `${id}@example.com`, confirmed, metadata]
    );
    return id;
  }
  async function as(id,fn,role=id?'authenticated':'anon') {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);
    await db.query("select set_config('request.jwt.claim.role',$1,false)",[role]);
    await db.exec(`set role ${role}`);
    try{return await fn();}finally{await db.exec("reset role; select set_config('request.jwt.claim.sub','',false); select set_config('request.jwt.claim.role','',false)");}
  }
  return { db, as, user };
}
