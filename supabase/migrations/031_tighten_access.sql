-- 031_tighten_access.sql
-- Closes gaps that let a signed-in person reach data outside their own organisation
-- or give themselves more access than they were given.
--
--   1. agent_deposits   two "any signed-in user" policies survived the rename from
--                       settlements (009). org_read_/org_write_ already cover the app.
--   2. org_isolation    older duplicates of the org policies, built on get_my_org_id().
--                       That function ignores locked people and suspended organisations,
--                       so they kept access after being locked out in the console.
--   3. staff_users      the browser may only change a person's own name, email and
--                       last active time. Roles, locks and removals go through the
--                       server routes, which use the service role.
--   4. staff_invites    signup used to believe the organisation and role sent by the
--                       browser. An invite is now a row only the server can write.
--
-- Release the app code with this: until then sending an invite shows an error.
-- Works before or after 030.

begin;

-- ------------------------------------------------------------
-- 1 and 2. Policies that opened more than their own organisation
-- ------------------------------------------------------------
drop policy if exists "authenticated_read_settlements"  on public.agent_deposits;
drop policy if exists "authenticated_write_settlements" on public.agent_deposits;

do $$
declare
  t text;
begin
  foreach t in array array[
    'agent_deposits', 'agents', 'collection_pickups', 'daily_balances',
    'daily_rates', 'individual_deposits', 'regional_offices', 'staff_users'
  ] loop
    execute format('drop policy if exists "org_isolation" on public.%I', t);
  end loop;
end$$;

-- ------------------------------------------------------------
-- 3. staff_users: read your team, change only your own details
-- ------------------------------------------------------------
drop policy if exists "org_insert"            on public.staff_users;
drop policy if exists "org_write_staff_users" on public.staff_users;

drop policy if exists "own_update_staff_users" on public.staff_users;
create policy "own_update_staff_users" on public.staff_users
  for update to authenticated
  using (id = auth.uid() and organisation_id = public.current_org_id())
  with check (id = auth.uid() and organisation_id = public.current_org_id());

revoke insert, update, delete, truncate on public.staff_users from anon, authenticated;
grant update (name, email, last_active_at) on public.staff_users to authenticated;

-- ------------------------------------------------------------
-- 4. Invites
-- ------------------------------------------------------------
-- The invite route adds a row, passes its id along with the invitation, and
-- removes it afterwards. No policies on purpose: only the service role uses it.
-- invited_by has no foreign key because Kayd staff can invite too.
create table if not exists public.staff_invites (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  email           text not null,
  invited_by      uuid,
  created_at      timestamptz not null default now()
);

alter table public.staff_invites enable row level security;
revoke all on public.staff_invites from anon, authenticated;
grant select, insert, delete on public.staff_invites to service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Everything in raw_user_meta_data can be written by whoever signs up.
  meta         jsonb := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
  v_name       text  := coalesce(meta ->> 'name', split_part(NEW.email, '@', 1));
  v_invited_by uuid;
  v_role       text;
  v_org        uuid;
begin
  if coalesce(NEW.raw_app_meta_data ->> 'kayd_staff', '') = 'true' then
    return NEW;
  end if;

  if meta ? 'invite_id' then
    delete from public.staff_invites
     where id::text = meta ->> 'invite_id'
       and lower(email) = lower(NEW.email)
    returning organisation_id, invited_by into v_org, v_invited_by;
    if v_org is null then
      raise exception 'This invite is not valid.' using errcode = '42501';
    end if;
    v_role := 'staff';
  elsif meta ? 'organisation_id' or meta ? 'invited_by' then
    -- Only the old invite code, or someone trying to pick an organisation.
    raise exception 'Joining an organisation needs an invite.' using errcode = '42501';
  else
    -- Public signup: a new organisation owned by this person
    insert into public.organisations (name)
    values (v_name || '''s organisation')
    returning id into v_org;
    v_role := 'admin';
  end if;

  insert into public.staff_users (id, email, name, role, invited_by, status, organisation_id)
  values (NEW.id, NEW.email, v_name, v_role, v_invited_by, 'active', v_org)
  on conflict (id) do update set
    email           = excluded.email,
    name            = coalesce(excluded.name, public.staff_users.name),
    organisation_id = coalesce(public.staff_users.organisation_id, excluded.organisation_id);

  return NEW;
end;
$$;

notify pgrst, 'reload schema';

commit;
