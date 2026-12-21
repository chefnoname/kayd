-- 028_user_last_active.sql
-- True "last active" time for a person.
--
-- auth.users.last_sign_in_at (and its mirror, staff_users.last_active_at) only
-- moves on a real sign-in, so someone who stays signed in looks idle. This takes
-- the latest of three sources instead:
--   • last_sign_in_at            the fallback
--   • auth.sessions.updated_at   moves on every silent token refresh
--   • activity_log.created_at    survives sign-out, which deletes session rows
-- greatest() ignores nulls, so the result is null only if all three are empty.
--
-- Service role only: these functions read the auth schema.
-- (026 and 027 belong to the expenses and payouts work.)

create or replace function public.user_last_active(uid uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    (select last_sign_in_at from auth.users where id = uid),
    (select max(updated_at) from auth.sessions where user_id = uid),
    (select max(created_at) from public.activity_log where actor_id = uid)
  );
$$;

revoke execute on function public.user_last_active(uuid) from public, anon, authenticated;
grant execute on function public.user_last_active(uuid) to service_role;

-- Many people in one call, for tables. Also returns the real sign-in time,
-- which the API cannot read from the auth schema directly.
create or replace function public.users_last_active(uids uuid[])
returns table (user_id uuid, last_active_at timestamptz, last_sign_in_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, public.user_last_active(u.id), u.last_sign_in_at
    from auth.users u
   where u.id = any (uids);
$$;

revoke execute on function public.users_last_active(uuid[]) from public, anon, authenticated;
grant execute on function public.users_last_active(uuid[]) to service_role;
