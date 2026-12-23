-- 030_master_account.sql
-- One Kayd master account that can open any organisation and work in it as an admin.
--
--   1. kayd_staff.is_master      at most one row can be true (unique index).
--   2. kayd_access_log           opening an account needs an organisation and an end time
--                                of 8 hours at most. Clients can no longer read the log.
--   3. kayd_master_access()      the organisation the caller has open right now, if any.
--                                It is READ FROM THE LOG, so access without a log row
--                                is impossible, and the log is append-only (019).
--   4. current_org_id() / current_user_role()  answer for the open account, so every
--                                existing org-scoped policy works for the master too.
--                                Nothing changes for client logins.
--   5. log_kayd_change()         every change the master makes to a client's records adds
--                                a line to Kayd's own access log.
--   6. kayd_set_master(email)    chooses or moves the master account. Logged. The master is
--                                also the only login the console lets in.
--
-- After running this, choose the account (it must already be Kayd staff):
--   select public.kayd_set_master('name@example.com');

begin;

-- ------------------------------------------------------------
-- 1. Only one master
-- ------------------------------------------------------------
alter table public.kayd_staff
  add column if not exists is_master boolean not null default false;

create unique index if not exists kayd_staff_one_master_idx
  on public.kayd_staff (is_master) where is_master;

-- The master has to be handed over before that person can be removed.
alter table public.kayd_staff drop constraint if exists kayd_staff_master_not_removed;
alter table public.kayd_staff
  add constraint kayd_staff_master_not_removed check (not (is_master and removed_at is not null));

-- ------------------------------------------------------------
-- 2. What a log row must hold to open an account
-- ------------------------------------------------------------
-- The app asks for 8 hours; 5 minutes more leaves room for clocks that differ.
alter table public.kayd_access_log drop constraint if exists kayd_access_log_open_account_check;
alter table public.kayd_access_log
  add constraint kayd_access_log_open_account_check check (
    action <> 'opened_account'
    or (
      organisation_id is not null
      and expires_at is not null and expires_at <= created_at + interval '8 hours 5 minutes'
    )
  );

-- The log is Kayd's own record now: service role only.
drop policy if exists "org_admin_read_kayd_access_log" on public.kayd_access_log;

create index if not exists kayd_access_log_master_idx
  on public.kayd_access_log (staff_id, id desc)
  where action in ('opened_account', 'closed_account');

-- ------------------------------------------------------------
-- 3. The account the master has open
-- ------------------------------------------------------------
-- The latest open/close row decides, so only one account is open at a time.
create or replace function public.kayd_master_access()
returns table (organisation_id uuid, organisation_name text, expires_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.name, l.expires_at
    from public.kayd_staff s
    cross join lateral (
      select a.organisation_id, a.action, a.expires_at
        from public.kayd_access_log a
       where a.staff_id = s.id
         and a.action in ('opened_account', 'closed_account')
       order by a.id desc
       limit 1
    ) l
    join public.organisations o on o.id = l.organisation_id
   where s.id = auth.uid()
     and s.is_master
     and s.removed_at is null
     and l.action = 'opened_account'
     and l.expires_at > now();
$$;

revoke all on function public.kayd_master_access() from public, anon;
grant execute on function public.kayd_master_access() to authenticated;

-- ------------------------------------------------------------
-- 4. Row-level security helpers
-- ------------------------------------------------------------
-- coalesce() stops at the first answer, so client logins never reach the
-- second lookup. A suspended organisation is still open to the master.
create or replace function public.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select s.organisation_id
       from public.staff_users s
       join public.organisations o on o.id = s.organisation_id
      where s.id = auth.uid()
        and s.locked_at is null
        and o.status <> 'suspended'),
    (select m.organisation_id from public.kayd_master_access() m)
  );
$$;

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select role from public.staff_users where id = auth.uid()),
    (select 'admin' from public.kayd_master_access())
  );
$$;

-- organisations_read_own looks in staff_users, where the master has no row.
drop policy if exists "organisations_read_master" on public.organisations;
create policy "organisations_read_master" on public.organisations
  for select to authenticated
  using (id = (select m.organisation_id from public.kayd_master_access() m));

-- ------------------------------------------------------------
-- 5. Changes made by Kayd
-- ------------------------------------------------------------
-- activity_log already records who changed what. This adds a line to the access
-- log, next to the opening it belongs to, when Kayd made the change.
-- Trigger arguments name columns to ignore on UPDATE, as in log_activity().
create or replace function public.log_kayd_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_row  jsonb;
  v_org  uuid;
begin
  select name into v_name from public.kayd_staff where id = auth.uid();
  if v_name is null then
    return null;
  end if;
  if TG_OP = 'UPDATE' and (to_jsonb(OLD) - TG_ARGV) = (to_jsonb(NEW) - TG_ARGV) then
    return null;
  end if;

  v_row := case when TG_OP = 'DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
  v_org := (case when TG_TABLE_NAME = 'organisations' then v_row ->> 'id'
                 else v_row ->> 'organisation_id' end)::uuid;

  insert into public.kayd_access_log (organisation_id, staff_id, staff_name, action, target_name)
  values (
    v_org, auth.uid(), v_name,
    case TG_OP when 'INSERT' then 'added_record' when 'UPDATE' then 'edited_record' else 'deleted_record' end,
    case TG_TABLE_NAME
      when 'agent_deposits'               then 'agent deposit'
      when 'individual_deposits'          then 'deposit'
      when 'individual_deposit_movements' then 'deposit release'
      when 'collection_pickups'           then 'location collection'
      when 'cit_collections'              then 'HQ collection'
      when 'collection_companies'         then 'collection company'
      when 'daily_balances'               then 'End of Day'
      when 'daily_rates'                  then 'daily rate'
      when 'rate_entries'                 then 'send and receive rates'
      when 'agents'                       then 'agent'
      when 'agent_custom_columns'         then 'agent table column'
      when 'regional_offices'             then 'location'
      when 'expenses'                     then 'expense'
      when 'payouts'                      then 'payout'
      when 'sales'                        then 'sales transaction'
      when 'staff_users'                  then 'team member'
      when 'organisations'                then 'organisation details'
      else replace(TG_TABLE_NAME, '_', ' ')
    end
  );
  return null;
end;
$$;

do $$
declare
  spec text[];
  -- daily_balances: the dashboard creates each day's row by itself, so only
  -- later changes to it count.
  specs text[][] := array[
    array['agent_deposits',               'insert or update or delete', ''],
    array['individual_deposits',          'insert or update or delete', 'balance_usd,status,released_at,released_to'],
    array['individual_deposit_movements', 'insert or update or delete', ''],
    array['collection_pickups',           'insert or update or delete', ''],
    array['cit_collections',              'insert or update or delete', ''],
    array['collection_companies',         'insert or update or delete', ''],
    array['daily_balances',               'update or delete',           'updated_at'],
    array['daily_rates',                  'insert or update or delete', ''],
    array['rate_entries',                 'insert or update or delete', ''],
    array['agents',                       'insert or update or delete', 'updated_at,balance_usd,last_agent_deposit'],
    array['agent_custom_columns',         'insert or update or delete', 'updated_at'],
    array['regional_offices',             'insert or update or delete', 'cash_held_gbp,last_collection_date'],
    array['expenses',                     'insert or update or delete', ''],
    array['payouts',                      'insert or update or delete', ''],
    array['sales',                        'insert or update or delete', ''],
    array['staff_users',                  'insert or update or delete', 'last_active_at,has_seen_tour,onboarded_at'],
    array['organisations',                'update or delete',           '']
  ];
  args text;
begin
  foreach spec slice 1 in array specs loop
    if to_regclass('public.' || spec[1]) is null then
      raise notice 'log_kayd_change: table % not found, skipped', spec[1];
      continue;
    end if;
    select coalesce(string_agg(quote_literal(x), ', '), '') into args
      from unnest(string_to_array(spec[3], ',')) x where x <> '';
    execute format('drop trigger if exists log_kayd_change on public.%I', spec[1]);
    execute format(
      'create trigger log_kayd_change after %s on public.%I
         for each row execute function public.log_kayd_change(%s)',
      spec[2], spec[1], args
    );
  end loop;
end$$;

-- Some "who did this" columns point at staff_users, where Kayd staff have no
-- row, so saving would fail. Leave them empty; the logs hold who it was.
-- Checks the value, not auth.uid(), so it also covers server routes.
create or replace function public.clear_kayd_staff_ref()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.kayd_staff where id = (to_jsonb(NEW) ->> TG_ARGV[0])::uuid
  ) then
    NEW := jsonb_populate_record(NEW, jsonb_build_object(TG_ARGV[0], null));
  end if;
  return NEW;
end;
$$;

do $$
declare
  r record;
begin
  -- Every single-column foreign key to staff_users, whatever this database has.
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'public.staff_users'::regclass
       and array_length(c.conkey, 1) = 1
  loop
    execute format('drop trigger if exists %I on %s', 'clear_kayd_staff_' || r.col, r.tbl);
    execute format(
      'create trigger %I before insert or update of %I on %s
         for each row execute function public.clear_kayd_staff_ref(%L)',
      'clear_kayd_staff_' || r.col, r.col, r.tbl, r.col
    );
  end loop;
end$$;

-- ------------------------------------------------------------
-- 6. Choosing the master
-- ------------------------------------------------------------
create or replace function public.kayd_set_master(p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff public.kayd_staff;
  v_org   uuid;
begin
  select * into v_staff
    from public.kayd_staff
   where lower(email) = lower(btrim(p_email)) and removed_at is null;
  if not found then
    raise exception 'No active Kayd staff account uses %. Add it to the console first.', p_email;
  end if;

  -- Supabase sets app_metadata just after it inserts the user, so
  -- handle_new_user() can miss kayd_staff and give the new login an empty
  -- organisation of its own. That would win over the client account it opens.
  -- Remove it, but only if nobody else is in it and nothing was recorded.
  select organisation_id into v_org from public.staff_users where id = v_staff.id;
  if found then
    if exists (select 1 from public.staff_users where organisation_id = v_org and id <> v_staff.id)
       or exists (select 1 from public.agents where organisation_id = v_org)
       or exists (select 1 from public.regional_offices where organisation_id = v_org)
       or exists (select 1 from public.agent_deposits where organisation_id = v_org)
       or exists (select 1 from public.individual_deposits where organisation_id = v_org)
       or exists (select 1 from public.collection_pickups where organisation_id = v_org)
       or exists (select 1 from public.expenses where organisation_id = v_org)
       or exists (select 1 from public.payouts where organisation_id = v_org)
       or exists (select 1 from public.sales where organisation_id = v_org) then
      raise exception '% is also a client login with records. Use an email that is not a client.', p_email;
    end if;
    delete from public.staff_users where id = v_staff.id;
    delete from public.organisations where id = v_org;
  end if;

  if v_staff.is_master then
    return;
  end if;

  update public.kayd_staff set is_master = false where is_master;
  update public.kayd_staff set is_master = true where id = v_staff.id;

  insert into public.kayd_access_log (staff_id, staff_name, action, target_user_id, target_name)
  values (v_staff.id, v_staff.name, 'master_changed', v_staff.id, v_staff.name);
end;
$$;

revoke all on function public.kayd_set_master(text) from public, anon, authenticated;
grant execute on function public.kayd_set_master(text) to service_role;

notify pgrst, 'reload schema';

commit;
