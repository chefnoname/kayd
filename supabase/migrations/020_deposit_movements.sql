-- 020_deposit_movements.sql
-- Deposit ledger: full history per depositor and partial releases.
--
--   1. individual_deposit_movements   append-only trail of money leaving (or, for
--                                     recovered history, being adjusted on) a deposit.
--   2. individual_deposits.balance_usd  remaining balance, always recomputed by the
--                                     database from amount_usd + movements.
--   3. Backfill                       history for deposits that existed before this file.
--   4. Guards                         triggers that keep balance_usd and status honest,
--                                     whoever writes the row.
--   5. release_individual_deposit()   the one way the app releases money. Locks the
--                                     deposit row, so two releases at once cannot overdraw.
--   6. Activity log                   movements are logged like every other money table.
--
-- Meaning of the columns after this migration:
--   individual_deposits.amount_usd   the ORIGINAL amount received (the opening entry).
--                                    It can be corrected only while the deposit has no
--                                    movements; after that the database rejects changes.
--   individual_deposits.balance_usd  what is still held = amount_usd + adjustments - releases.
--   individual_deposits.status       'released' once the balance reaches zero by a release.
--                                    released_at / released_to describe that final release.
--
-- Safe to run more than once: the backfill only touches deposits whose
-- balance_usd is still NULL, and every object is dropped/created idempotently.
--
-- Runs in one transaction: if anything fails, nothing is changed (including
-- the activity-log trigger that the backfill switches off briefly).

begin;

-- ------------------------------------------------------------
-- 1. Movements table
-- ------------------------------------------------------------
create table if not exists public.individual_deposit_movements (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references public.organisations (id) on delete cascade,
  deposit_id       uuid not null references public.individual_deposits (id) on delete cascade,
  -- release:    money handed back. amount_usd > 0, taken off the balance.
  -- adjustment: a change to the held amount recovered from the activity log
  --             (someone edited the amount before this history existed).
  --             amount_usd is signed: negative lowers the balance.
  kind             text not null check (kind in ('release', 'adjustment')),
  amount_usd       numeric(14, 2) not null,
  released_to      text,
  note             text,
  occurred_at      timestamptz not null default now(),
  created_by       uuid references auth.users (id) on delete set null,
  backfilled       boolean not null default false,
  created_at       timestamptz not null default now(),
  constraint individual_deposit_movements_amount_check check (
    (kind = 'release' and amount_usd > 0) or
    (kind = 'adjustment' and amount_usd <> 0)
  )
);

create index if not exists individual_deposit_movements_deposit_idx
  on public.individual_deposit_movements (deposit_id, occurred_at, created_at);
create index if not exists individual_deposit_movements_org_idx
  on public.individual_deposit_movements (organisation_id);

alter table public.individual_deposit_movements enable row level security;

-- Read: own organisation only. There are deliberately NO insert / update /
-- delete policies: clients write movements only through
-- release_individual_deposit(), which checks the organisation itself.
drop policy if exists "org_read_individual_deposit_movements" on public.individual_deposit_movements;
create policy "org_read_individual_deposit_movements" on public.individual_deposit_movements
  for select
  to authenticated
  using (organisation_id = public.current_org_id());

-- ------------------------------------------------------------
-- 2. Remaining balance column (filled by the backfill below)
-- ------------------------------------------------------------
alter table public.individual_deposits
  add column if not exists balance_usd numeric(14, 2);

-- ------------------------------------------------------------
-- 3. Backfill
--
-- For every deposit that has no balance yet:
--   a. Opening amount. If activity_log (from 019) holds the deposit's insert, or
--      its earliest update, and the logged amount edits chain exactly to today's
--      amount_usd, the earliest logged amount is the original and each amount
--      edit becomes an 'adjustment' movement (who, when, from/to in the note).
--      amount_usd is then restored to that original. Otherwise nothing is
--      invented: today's amount_usd stays as the opening amount.
--   b. Deposits already marked released get one 'release' movement for the
--      amount that was held when they were released (today's amount_usd),
--      dated released_at, to released_to, by whoever flipped the status if the
--      activity log knows.
--   c. balance_usd = 0 for released deposits, otherwise today's amount_usd.
--
-- The activity-log trigger on individual_deposits is switched off while this
-- runs so the backfill itself does not appear as staff edits in the console.
-- The movements table's own log trigger is created after the backfill for
-- the same reason.
-- ------------------------------------------------------------
alter table public.individual_deposits disable trigger log_activity;

do $$
declare
  d            record;
  a            record;
  v_opening    numeric(14, 2);
  v_chain      numeric(14, 2);
  v_recovered  boolean;
  v_actor      uuid;
begin
  for d in
    select * from public.individual_deposits where balance_usd is null for update
  loop
    v_opening := null;
    v_recovered := false;

    -- a. earliest logged amount for this deposit
    select case
             when l.action = 'insert' then (l.new_data ->> 'amount_usd')::numeric
             else (l.old_data ->> 'amount_usd')::numeric
           end
      into v_opening
      from public.activity_log l
     where l.entity_type = 'individual_deposits'
       and l.entity_id = d.id::text
       and l.action in ('insert', 'update')
     order by l.created_at, l.id
     limit 1;

    -- Deposits without an organisation (pre-005 leftovers, invisible to
    -- everyone under RLS) only get a balance; movements need an organisation.
    if v_opening is not null and d.organisation_id is not null then
      select v_opening + coalesce(sum(
               (l.new_data ->> 'amount_usd')::numeric - (l.old_data ->> 'amount_usd')::numeric
             ), 0)
        into v_chain
        from public.activity_log l
       where l.entity_type = 'individual_deposits'
         and l.entity_id = d.id::text
         and l.action = 'update'
         and (l.old_data ->> 'amount_usd')::numeric <> (l.new_data ->> 'amount_usd')::numeric;

      -- Only trust the log when it fully explains today's amount.
      v_recovered := (v_chain = d.amount_usd) and v_opening >= 0;
    end if;

    if v_recovered then
      for a in
        select l.created_at,
               (l.old_data ->> 'amount_usd')::numeric as old_amt,
               (l.new_data ->> 'amount_usd')::numeric as new_amt,
               (select u.id from auth.users u where u.id = l.actor_id) as actor
          from public.activity_log l
         where l.entity_type = 'individual_deposits'
           and l.entity_id = d.id::text
           and l.action = 'update'
           and (l.old_data ->> 'amount_usd')::numeric <> (l.new_data ->> 'amount_usd')::numeric
         order by l.created_at, l.id
      loop
        insert into public.individual_deposit_movements
          (organisation_id, deposit_id, kind, amount_usd, note, occurred_at, created_by, backfilled)
        values
          (d.organisation_id, d.id, 'adjustment', a.new_amt - a.old_amt,
           format('Amount edited from %s to %s. Recovered from the activity log.',
                  to_char(a.old_amt, 'FM999,999,999,990.00'),
                  to_char(a.new_amt, 'FM999,999,999,990.00')),
           a.created_at, a.actor, true);
      end loop;

      update public.individual_deposits set amount_usd = v_opening where id = d.id;
    end if;

    -- b. already-released deposits
    if d.status = 'released' and d.amount_usd > 0 and d.organisation_id is not null then
      select (select u.id from auth.users u where u.id = l.actor_id)
        into v_actor
        from public.activity_log l
       where l.entity_type = 'individual_deposits'
         and l.entity_id = d.id::text
         and l.action = 'update'
         and coalesce(l.old_data ->> 'status', '') <> 'released'
         and l.new_data ->> 'status' = 'released'
       order by l.created_at desc, l.id desc
       limit 1;

      insert into public.individual_deposit_movements
        (organisation_id, deposit_id, kind, amount_usd, released_to, note, occurred_at, created_by, backfilled)
      values
        (d.organisation_id, d.id, 'release', d.amount_usd, d.released_to,
         'Released in full before partial releases existed.',
         coalesce(d.released_at, d.created_at), v_actor, true);
    end if;

    -- c. remaining balance
    update public.individual_deposits
       set balance_usd = case when d.status = 'released' then 0 else d.amount_usd end
     where id = d.id;
  end loop;
end$$;

alter table public.individual_deposits enable trigger log_activity;

alter table public.individual_deposits alter column balance_usd set not null;
alter table public.individual_deposits alter column balance_usd set default 0;

alter table public.individual_deposits drop constraint if exists individual_deposits_balance_check;
alter table public.individual_deposits
  add constraint individual_deposits_balance_check check (balance_usd >= 0);

-- ------------------------------------------------------------
-- 4. Guards
-- ------------------------------------------------------------

-- Keeps balance_usd equal to amount_usd + movements on every write, whatever
-- value the client sent, and keeps status consistent with the balance.
create or replace function public.individual_deposit_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_net     numeric(14, 2);
  v_moved   boolean;
begin
  if TG_OP = 'INSERT' then
    -- A deposit inserted already 'released' (seed data, imports) gets its
    -- release movement from individual_deposit_after_insert().
    new.balance_usd := new.amount_usd;
    return new;
  end if;

  select coalesce(sum(case when m.kind = 'release' then -m.amount_usd else m.amount_usd end), 0),
         count(*) > 0
    into v_net, v_moved
    from public.individual_deposit_movements m
   where m.deposit_id = new.id;

  if new.amount_usd is distinct from old.amount_usd and v_moved then
    raise exception 'The deposited amount cannot be changed once money has been released from it. Record a release instead.'
      using errcode = '23514';
  end if;

  new.balance_usd := new.amount_usd + v_net;

  if new.status is distinct from old.status then
    if new.status = 'released' and new.balance_usd <> 0 then
      raise exception 'This deposit still holds %. Use Release to hand money back.', new.balance_usd
        using errcode = '23514';
    end if;
    if old.status = 'released' then
      raise exception 'A released deposit cannot be reopened.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists individual_deposit_guard on public.individual_deposits;
create trigger individual_deposit_guard
  before insert or update on public.individual_deposits
  for each row execute function public.individual_deposit_guard();

-- A deposit inserted with status 'released' gets a matching release movement,
-- so its history and balance agree from the start.
create or replace function public.individual_deposit_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'released' and new.amount_usd > 0 then
    insert into public.individual_deposit_movements
      (organisation_id, deposit_id, kind, amount_usd, released_to, occurred_at, created_by)
    values
      (new.organisation_id, new.id, 'release', new.amount_usd, new.released_to,
       coalesce(new.released_at, now()), coalesce(auth.uid(), new.created_by));
  end if;
  return null;
end;
$$;

drop trigger if exists individual_deposit_after_insert on public.individual_deposits;
create trigger individual_deposit_after_insert
  after insert on public.individual_deposits
  for each row execute function public.individual_deposit_after_insert();

-- Movement belongs to the deposit's organisation, whoever inserts it.
create or replace function public.individual_deposit_movement_prepare()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid;
begin
  select organisation_id into v_org
    from public.individual_deposits
   where id = new.deposit_id;
  if v_org is null then
    raise exception 'Deposit not found' using errcode = 'P0002';
  end if;
  new.organisation_id := v_org;
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end;
$$;

drop trigger if exists individual_deposit_movement_prepare on public.individual_deposit_movements;
create trigger individual_deposit_movement_prepare
  before insert on public.individual_deposit_movements
  for each row execute function public.individual_deposit_movement_prepare();

-- After a movement, recompute the deposit's balance (the guard does the sum and
-- the balance >= 0 check rejects an overdraw), and mark it released when a
-- release brings it to zero.
create or replace function public.individual_deposit_movement_apply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance numeric(14, 2);
  v_dep     uuid;
begin
  if TG_OP = 'DELETE' then
    v_dep := old.deposit_id;
  else
    v_dep := new.deposit_id;
  end if;

  -- On a cascade delete the deposit is already gone and this updates nothing.
  update public.individual_deposits
     set balance_usd = balance_usd   -- guard recomputes it
   where id = v_dep
  returning balance_usd into v_balance;

  if TG_OP = 'INSERT' then
    if new.kind = 'release' and v_balance = 0 then
      update public.individual_deposits
         set status = 'released',
             released_at = new.occurred_at,
             released_to = new.released_to
       where id = v_dep
         and status = 'held';
    end if;
  end if;

  return null;
end;
$$;

drop trigger if exists individual_deposit_movement_apply on public.individual_deposit_movements;
create trigger individual_deposit_movement_apply
  after insert or delete on public.individual_deposit_movements
  for each row execute function public.individual_deposit_movement_apply();

-- History is never rewritten.
drop trigger if exists individual_deposit_movements_no_update on public.individual_deposit_movements;
create trigger individual_deposit_movements_no_update
  before update on public.individual_deposit_movements
  for each row execute function public.reject_log_change();

-- ------------------------------------------------------------
-- 5. Release (full or partial)
-- ------------------------------------------------------------
create or replace function public.release_individual_deposit(
  p_deposit_id  uuid,
  p_amount      numeric,
  p_released_to text,
  p_note        text default null
)
returns public.individual_deposits
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org     uuid := public.current_org_id();
  v_dep     public.individual_deposits;
  v_amount  numeric(14, 2);
  v_to      text := nullif(btrim(coalesce(p_released_to, '')), '');
begin
  if v_org is null then
    raise exception 'Your account is not attached to an organisation.' using errcode = '42501';
  end if;

  -- Row lock: a second release on the same deposit waits here, then sees the
  -- balance left by the first.
  select * into v_dep
    from public.individual_deposits
   where id = p_deposit_id
     and organisation_id = v_org
   for update;

  if not found then
    raise exception 'Deposit not found.' using errcode = 'P0002';
  end if;
  if v_dep.status = 'released' or v_dep.balance_usd <= 0 then
    raise exception 'This deposit has already been fully released.' using errcode = '23514';
  end if;

  v_amount := round(p_amount, 2);
  if v_amount is null or v_amount <= 0 then
    raise exception 'Release amount must be greater than 0.' using errcode = '22023';
  end if;
  if v_amount > v_dep.balance_usd then
    raise exception 'Release amount (%) is more than the remaining balance (%).', v_amount, v_dep.balance_usd
      using errcode = '23514';
  end if;
  if v_to is null then
    raise exception '"Released to" is required.' using errcode = '22023';
  end if;

  insert into public.individual_deposit_movements
    (organisation_id, deposit_id, kind, amount_usd, released_to, note, created_by)
  values
    (v_org, v_dep.id, 'release', v_amount, v_to,
     nullif(btrim(coalesce(p_note, '')), ''), auth.uid());

  select * into v_dep from public.individual_deposits where id = p_deposit_id;
  return v_dep;
end;
$$;

revoke all on function public.release_individual_deposit(uuid, numeric, text, text) from public;
revoke all on function public.release_individual_deposit(uuid, numeric, text, text) from anon;
grant execute on function public.release_individual_deposit(uuid, numeric, text, text) to authenticated;

-- ------------------------------------------------------------
-- 6. Activity log
-- ------------------------------------------------------------
-- Movements are money: log every one. balance_usd on the deposit changes on
-- every release; ignore it there so a partial release is logged once (as the
-- movement), not twice.
drop trigger if exists log_activity on public.individual_deposit_movements;
create trigger log_activity
  after insert or update or delete on public.individual_deposit_movements
  for each row execute function public.log_activity();

drop trigger if exists log_activity on public.individual_deposits;
create trigger log_activity
  after insert or update or delete on public.individual_deposits
  for each row execute function public.log_activity('balance_usd');

-- Let PostgREST see the new table and function straight away.
notify pgrst, 'reload schema';

commit;
