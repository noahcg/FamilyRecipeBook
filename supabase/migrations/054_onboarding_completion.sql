-- A sign-in is distinct from a completed setup. Keep the historical sign-in
-- cohort, billing and household provisioning untouched.
begin;

create table public.onboarding_config (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null default now()
);
insert into public.onboarding_config default values;

create table public.onboarding_completions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  method text not null check (method in ('created','joined','collection','historical')),
  completed_at timestamptz,
  check ((method = 'historical') = (completed_at is null))
);

-- Store references only. Removing a subscription or account cancels its work.
create table public.onboarding_push_deliveries (
  user_id uuid not null references public.onboarding_completions(user_id) on delete cascade,
  subscription_id uuid not null references public.admin_push_subscriptions(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  attempt integer not null default 0 check (attempt between 0 and 5),
  next_attempt_at timestamptz not null default now(),
  lease_id uuid,
  primary key (user_id, subscription_id)
);
create index onboarding_push_due on public.onboarding_push_deliveries(next_attempt_at) where status = 'pending';
create index onboarding_push_subscription on public.onboarding_push_deliveries(subscription_id);

alter table public.onboarding_config enable row level security;
alter table public.onboarding_completions enable row level security;
alter table public.onboarding_push_deliveries enable row level security;
-- No client policies. Even the service role writes only through the functions below.
revoke all on public.onboarding_config, public.onboarding_completions, public.onboarding_push_deliveries
  from public, anon, authenticated, service_role;
grant select on public.onboarding_config, public.onboarding_completions, public.onboarding_push_deliveries
  to service_role;

-- The native app creates a cookbook with return=minimal and retrieves it
-- once owner membership has been created. Keep the owner and membership RLS
-- checks from 003/013 in force even on installs without blanket table grants.
grant select (id, full_name, requires_profile_name), update (full_name) on public.profiles to authenticated;
grant select (book_id, user_id) on public.book_members to authenticated;
grant insert (owner_id, title, description, creation_token, cover_style, sharing_enabled, icon),
  select (id, owner_id, title, description, creation_token, cover_style, sharing_enabled)
  on public.recipe_books to authenticated;

-- An empty shelf after a deletion is different from a first visit. Reveal only
-- the caller's own completion bit, never another account's history or a count.
create function public.has_completed_onboarding()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.onboarding_completions where user_id = auth.uid());
$$;
revoke all on function public.has_completed_onboarding() from public, anon, service_role;
grant execute on function public.has_completed_onboarding() to authenticated;

-- Match web and iOS. Trim whitespace, preserve spelling and joiners in real
-- names, and ignore invisible characters only for the placeholder comparison.
create function public.normalized_profile_name(candidate text)
returns text language plpgsql immutable strict set search_path = '' as $$
declare
  name text := btrim(candidate, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
  compact text;
begin
  if char_length(name) not between 1 and 100
    or name collate "C" ~ U&'[\0001-\001F\007F-\009F\2028\2029]' then return null; end if;
  -- Whitespace, blank braille and Unicode Default_Ignorable_Code_Point.
  compact := regexp_replace(name collate "C",
    U&'[\0020\00A0\00AD\034F\061C\115F-\1160\1680\17B4-\17B5\180B-\180F\2000-\200F\202A-\202F\205F-\206F\2800\3000\3164\FE00-\FE0F\FEFF\FFA0\FFF0-\FFF8\+01BCA0-\+01BCA3\+01D173-\+01D17A\+0E0000-\+0E0FFF]', '', 'g');
  if lower(compact collate "C") in ('', 'unnamedprofile') then return null; end if;
  return name;
end;
$$;
revoke all on function public.normalized_profile_name(text) from public, anon, authenticated, service_role;

-- An email-code request may still create an unnamed provisional account.
-- Unusable provider metadata must never break the creation of that account.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, full_name)
  values (new.id, coalesce(
    case when jsonb_typeof(new.raw_user_meta_data->'full_name') = 'string'
      then public.normalized_profile_name(new.raw_user_meta_data->>'full_name') end,
    case when jsonb_typeof(new.raw_user_meta_data->'name') = 'string'
      then public.normalized_profile_name(new.raw_user_meta_data->>'name') end
  ));
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;

-- Preserve legacy names. Existing clients that use the old flag must ask for a
-- missing name too. The flag alone is never sufficient to finish setup.
update public.profiles set requires_profile_name = true
  where not requires_profile_name and public.normalized_profile_name(full_name) is null;

create function public.validate_profile_name_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.full_name := public.normalized_profile_name(new.full_name);
  if new.full_name is null then
    raise exception 'Enter a name or nickname to continue.' using errcode = '23514';
  end if;
  new.requires_profile_name := true;
  return new;
end;
$$;
revoke all on function public.validate_profile_name_update() from public, anon, authenticated, service_role;
create trigger validate_profile_name_update before update of full_name, requires_profile_name on public.profiles
  for each row execute function public.validate_profile_name_update();

-- A prior member can repair a name on return. Never invent completion dates
-- or send notifications for pre-rollout accounts, even if they finish later.
create function public.recognize_historical_onboarding(target_user uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.onboarding_completions(user_id, method)
  select p.id, 'historical'
  from public.profiles p join auth.users u on u.id = p.id cross join public.onboarding_config c
  where (target_user is null or p.id = target_user)
    and u.created_at < c.started_at and u.email_confirmed_at is not null
    and public.normalized_profile_name(p.full_name) is not null
    and (exists (select 1 from public.book_members m where m.user_id = p.id)
      or exists (select 1 from public.official_collection_readers r
        join public.official_collections oc on oc.id = r.collection_id
        where r.user_id = p.id and oc.published))
  on conflict (user_id) do nothing;
$$;
revoke all on function public.recognize_historical_onboarding(uuid) from public, anon, authenticated, service_role;
select public.recognize_historical_onboarding(null);

create function public.recognize_repaired_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.recognize_historical_onboarding(new.id);
  return new;
end;
$$;
revoke all on function public.recognize_repaired_profile() from public, anon, authenticated, service_role;
create trigger recognize_repaired_profile after update of full_name on public.profiles
  for each row when (old.full_name is distinct from new.full_name) execute function public.recognize_repaired_profile();

-- Only the explicit actions below can call this. An arbitrary book_members
-- insert by a keeper never establishes consent to join. ON CONFLICT serializes
-- concurrent finishes and a rollback also removes any queued deliveries.
create function public.record_onboarding_completion(actor uuid, action_kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  confirmed boolean;
  eligible boolean;
  display_name text;
begin
  select u.email_confirmed_at is not null, u.created_at >= c.started_at,
         public.normalized_profile_name(p.full_name)
    into confirmed, eligible, display_name
    from auth.users u join public.profiles p on p.id = u.id cross join public.onboarding_config c
    where u.id = actor;
  if not found or not confirmed then
    raise exception 'Verify your email to continue.' using errcode = '42501';
  end if;
  if display_name is null then
    raise exception 'Enter a name or nickname to continue.' using errcode = '23514';
  end if;
  -- A maintenance insert without a user request still needs a valid owner.
  if action_kind is null then return; end if;
  insert into public.onboarding_completions(user_id, method, completed_at)
    values (actor, case when eligible then action_kind else 'historical' end,
      case when eligible then clock_timestamp() end)
    on conflict (user_id) do nothing;
  if found and eligible then
    insert into public.onboarding_push_deliveries(user_id, subscription_id)
      select actor, s.id from public.admin_push_subscriptions s for key share;
  end if;
end;
$$;
revoke all on function public.record_onboarding_completion(uuid,text) from public, anon, authenticated, service_role;

-- Native creates through the owner-only RLS policy. Web binds the owner to
-- the signed-in user and sends the idempotent creation token as service_role.
create function public.record_cookbook_onboarding()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() = new.owner_id then
    perform public.record_onboarding_completion(new.owner_id, 'created');
  elsif auth.role() = 'service_role' then
    perform public.record_onboarding_completion(new.owner_id,
      case when new.creation_token is not null then 'created' end);
  end if;
  return new;
end;
$$;
revoke all on function public.record_cookbook_onboarding() from public, anon, authenticated, service_role;
create trigger record_cookbook_onboarding after insert on public.recipe_books
  for each row execute function public.record_cookbook_onboarding();

-- Keep the existing invitation/collection locking, limits and permissions
-- intact. The private implementations can only be reached through the original
-- RPC names. A name/verification failure rolls back the entire RPC.
alter function public.accept_book_invitation(text) rename to apply_book_invitation;
alter function public.accept_book_invitation_link(text) rename to apply_book_invitation_link;
alter function public.join_official_collection(uuid) rename to apply_official_collection;
revoke all on function public.apply_book_invitation(text), public.apply_book_invitation_link(text),
  public.apply_official_collection(uuid) from public, anon, authenticated, service_role;

create function public.accept_book_invitation(invitation_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare book uuid;
begin
  book := public.apply_book_invitation(invitation_token);
  perform public.record_onboarding_completion(auth.uid(), 'joined');
  return book;
end;
$$;
create function public.accept_book_invitation_link(invitation_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare book uuid;
begin
  book := public.apply_book_invitation_link(invitation_token);
  perform public.record_onboarding_completion(auth.uid(), 'joined');
  return book;
end;
$$;
create function public.join_official_collection(target_collection_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.apply_official_collection(target_collection_id);
  perform public.record_onboarding_completion(auth.uid(), 'collection');
end;
$$;
revoke all on function public.accept_book_invitation(text), public.accept_book_invitation_link(text),
  public.join_official_collection(uuid) from public, anon, service_role;
grant execute on function public.accept_book_invitation(text), public.accept_book_invitation_link(text),
  public.join_official_collection(uuid) to authenticated;

-- One worker lease per device. SKIP LOCKED lets scheduled and immediate work
-- safely overlap. Reclaim abandoned leases after five minutes, at most 5 tries.
create function public.claim_onboarding_pushes(batch_size integer default 20)
returns table(user_id uuid, subscription_id uuid, admin_id uuid, endpoint text, p256dh text,
  auth text, lease_id uuid, attempt integer)
language plpgsql security definer set search_path = '' as $$
begin
  update public.onboarding_push_deliveries d set status = 'failed', lease_id = null
    where d.status = 'pending' and d.attempt = 5 and d.next_attempt_at <= now();
  return query
    with due as (
      select d.user_id, d.subscription_id from public.onboarding_push_deliveries d
      where d.status = 'pending' and d.next_attempt_at <= now() and d.attempt < 5
      order by d.next_attempt_at, d.user_id, d.subscription_id
      limit greatest(1, least(coalesce(batch_size, 20), 50)) for update skip locked
    ), claimed as (
      update public.onboarding_push_deliveries d
        set lease_id = gen_random_uuid(), attempt = d.attempt + 1,
          next_attempt_at = now() + interval '5 minutes'
        from due where d.user_id = due.user_id and d.subscription_id = due.subscription_id
        returning d.user_id, d.subscription_id, d.lease_id, d.attempt
    )
    select c.user_id, c.subscription_id, s.user_id, s.endpoint, s.p256dh, s.auth, c.lease_id, c.attempt
      from claimed c join public.admin_push_subscriptions s on s.id = c.subscription_id;
end;
$$;

create function public.finish_onboarding_push(
  target_user_id uuid, target_subscription_id uuid, target_lease_id uuid, result text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if result is null or result not in ('sent','retry','failed','expired') then
    raise exception 'Unknown delivery result.';
  end if;
  -- A batch may have several signups targeting one dead endpoint. Serialize
  -- removal on the parent before locking delivery rows that cascade on delete.
  if result = 'expired' then
    perform 1 from public.admin_push_subscriptions where id = target_subscription_id for update;
    if not found then return true; end if;
  end if;
  update public.onboarding_push_deliveries d
    set lease_id = null, status = case
      when result = 'sent' then 'sent'
      when result = 'retry' and d.attempt < 5 then 'pending'
      else 'failed' end,
      next_attempt_at = now() + make_interval(mins => (array[1,5,15,30,60])[d.attempt])
    where d.user_id = target_user_id and d.subscription_id = target_subscription_id
      and d.status = 'pending' and d.lease_id = target_lease_id;
  if not found then return false; end if;
  if result = 'expired' then
    delete from public.admin_push_subscriptions where id = target_subscription_id;
  end if;
  return true;
end;
$$;
revoke all on function public.claim_onboarding_pushes(integer),
  public.finish_onboarding_push(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.claim_onboarding_pushes(integer),
  public.finish_onboarding_push(uuid,uuid,uuid,text) to service_role;

commit;
