-- 032_several_masters.sql
-- Allows more than one Kayd master account. Each can open any organisation, one at a time,
-- and each opening and change is logged under the person who made it (030).
--
--   kayd_add_master(email)      makes a Kayd login a master, next to the existing ones.
--                               Replaces kayd_set_master, which moved the one master.
--   kayd_remove_master(email)   takes it away again and ends any account they have open.
--                               Refuses the last one, so the console always has a login.
--
-- Only masters can sign in to the console, as before.

begin;

drop index if exists public.kayd_staff_one_master_idx;
drop function if exists public.kayd_set_master(text);

create or replace function public.kayd_add_master(p_email text)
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

  update public.kayd_staff set is_master = true where id = v_staff.id;

  insert into public.kayd_access_log (staff_id, staff_name, action, target_user_id, target_name)
  values (v_staff.id, v_staff.name, 'master_changed', v_staff.id, v_staff.name);
end;
$$;

create or replace function public.kayd_remove_master(p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff public.kayd_staff;
begin
  -- Lock every master first, so two removals at once can't leave none.
  perform 1 from public.kayd_staff where is_master for update;

  select * into v_staff
    from public.kayd_staff
   where lower(email) = lower(btrim(p_email)) and is_master;
  if not found then
    raise exception '% is not a master account.', p_email;
  end if;
  if not exists (select 1 from public.kayd_staff where is_master and id <> v_staff.id) then
    raise exception '% is the only master account. Add another one first.', p_email;
  end if;

  -- kayd_master_access() needs is_master, so any open account closes here too.
  update public.kayd_staff set is_master = false where id = v_staff.id;

  insert into public.kayd_access_log (staff_id, staff_name, action, target_user_id, target_name)
  values (v_staff.id, v_staff.name, 'master_removed', v_staff.id, v_staff.name);
end;
$$;

revoke all on function public.kayd_add_master(text) from public, anon, authenticated;
revoke all on function public.kayd_remove_master(text) from public, anon, authenticated;
grant execute on function public.kayd_add_master(text) to service_role;
grant execute on function public.kayd_remove_master(text) to service_role;

notify pgrst, 'reload schema';

commit;
