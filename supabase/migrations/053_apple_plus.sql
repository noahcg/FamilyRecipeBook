-- Apple subscriptions remain independent of Stripe billing records.
alter table public.billing_accounts
  add column apple_plus_expires_at timestamptz,
  add column apple_plus_auto_renew boolean,
  add column apple_plus_status integer;

create table public.apple_plus_subscriptions (
  environment text not null check (environment in ('Production', 'Sandbox')),
  original_transaction_id text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  transaction_id text not null,
  expires_at timestamptz,
  status integer not null check (status between 1 and 5),
  auto_renew boolean not null,
  observed_at timestamptz not null,
  primary key (environment, original_transaction_id)
);
alter table public.apple_plus_subscriptions enable row level security;
revoke all on public.apple_plus_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.apple_plus_subscriptions to service_role;

-- The caller is the trusted verifier. Serialize per account and per original
-- transaction. Old observations cannot overwrite a newer refund or renewal.
create function public.record_apple_plus(
  p_environment text, p_original text, p_user uuid, p_transaction text,
  p_expires timestamptz, p_status integer, p_auto_renew boolean, p_observed timestamptz
) returns void language plpgsql security definer set search_path = '' as $$
declare existing_user uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text, 26026));
  insert into public.apple_plus_subscriptions as s
    (environment, original_transaction_id, user_id, transaction_id, expires_at, status, auto_renew, observed_at)
  values (p_environment, p_original, p_user, p_transaction, p_expires, p_status, p_auto_renew, p_observed)
  on conflict (environment, original_transaction_id) do update set
    transaction_id = excluded.transaction_id, expires_at = excluded.expires_at,
    status = excluded.status, auto_renew = excluded.auto_renew, observed_at = excluded.observed_at
  where s.user_id = excluded.user_id and s.observed_at <= excluded.observed_at;
  select user_id into existing_user from public.apple_plus_subscriptions
    where environment = p_environment and original_transaction_id = p_original;
  if existing_user is distinct from p_user then raise exception 'APPLE_ACCOUNT_MISMATCH'; end if;

  update public.billing_accounts b set
    (apple_plus_expires_at, apple_plus_auto_renew, apple_plus_status) = (
      select s.expires_at, s.auto_renew, s.status
      from public.apple_plus_subscriptions s
      where s.user_id = p_user
      order by (s.status in (1, 4) and s.expires_at > now()) desc nulls last,
               s.expires_at desc nulls last, s.observed_at desc limit 1
    )
    where b.user_id = p_user;
end;
$$;
revoke all on function public.record_apple_plus(text,text,uuid,text,timestamptz,integer,boolean,timestamptz) from public, anon, authenticated;
grant execute on function public.record_apple_plus(text,text,uuid,text,timestamptz,integer,boolean,timestamptz) to service_role;

create function public.account_has_effective_plus(target_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.billing_accounts b where b.user_id = target_user
      and (b.grandfathered_plus
        or (b.apple_plus_status in (1, 4) and b.apple_plus_expires_at > now())
        or (coalesce(b.status, b.plan) in ('active', 'trialing')
          and (b.refunded_subscription_id is null or b.refunded_subscription_id is distinct from b.stripe_subscription_id)
          and (not coalesce(b.cancel_at_period_end, false) or b.current_period_end is null or b.current_period_end > now())))
  );
$$;
revoke all on function public.account_has_effective_plus(uuid) from public, anon, authenticated;

create or replace function public.book_owner_has_plus(target_book_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.account_has_effective_plus((select owner_id from public.recipe_books where id = target_book_id));
$$;

create or replace function public.native_can_print_recipe()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.account_has_effective_plus(auth.uid());
$$;
create or replace function public.can_import_recipe_url()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.account_has_effective_plus(auth.uid());
$$;
revoke all on function public.native_can_print_recipe(), public.can_import_recipe_url() from public, anon;
grant execute on function public.native_can_print_recipe(), public.can_import_recipe_url() to authenticated;

create or replace function public.enforce_free_creation_limits()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  target_user uuid;
  cookbook_count integer;
  recipe_count integer;
  eligible_book uuid;
begin
  if tg_table_name = 'recipe_books' then
    target_user := new.owner_id;
  else
    select owner_id into target_user from public.recipe_books where id = new.book_id;
    if target_user is null then
      raise exception using errcode = 'P0001', message = 'COOKBOOK_NOT_FOUND';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(target_user::text, 26026));
  if public.account_has_effective_plus(target_user) then
    return new;
  end if;

  if tg_table_name = 'recipe_books' then
    select count(*) into cookbook_count
    from public.recipe_books
    where owner_id = target_user;
    if cookbook_count >= 1 then
      raise exception using errcode = 'P0001', message = 'COOKBOOK_LIMIT_REACHED';
    end if;
    return new;
  end if;

  -- Only the owner can add recipes while the cookbook operates on Free.
  if new.created_by <> target_user then
    raise exception using errcode = 'P0001', message = 'CONTRIBUTOR_REQUIRES_PLUS';
  end if;

  select id into eligible_book
  from public.recipe_books
  where owner_id = target_user
  order by created_at asc nulls last, id asc
  limit 1;
  if new.book_id <> eligible_book then
    raise exception using errcode = 'P0001', message = 'FREE_COOKBOOK_ONLY';
  end if;

  select count(*) into recipe_count
  from public.recipes
  where book_id = new.book_id;
  if recipe_count >= 50 then
    raise exception using errcode = 'P0001', message = 'RECIPE_LIMIT_REACHED';
  end if;

  return new;
end;
$$;
