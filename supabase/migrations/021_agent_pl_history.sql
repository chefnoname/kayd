-- 021_agent_pl_history.sql
-- Stored, dated history of each agent's Rate P/L.
--
-- The Agents page shows a live "Rate P/L" per agent:
--
--   (today's receive rate − rate used on the agent's most recent deposit)
--     × agents.balance_usd, rounded to cents
--
-- It was never stored, and its history vanished whenever the agent paid (the
-- most recent deposit, and so the starting rate, moves). This migration keeps
-- that same figure, unchanged in meaning, and records it:
--
--   1. agent_rate_pl()            the formula above, in one place.
--   2. agent_pl_snapshots         one row per agent per business date: the
--                                 day's receive rate, starting rate, balance,
--                                 the P/L, and the change since the previous
--                                 snapshot (including anything locked in by a
--                                 payment in between).
--   3. agent_pl_realised          one row per agent deposit (the agent paying):
--                                 the P/L locked in at the payment rate.
--   4. refresh_agent_pl_snapshot() recomputes one agent's snapshot for a date.
--   5. Triggers, so no cron job or page visit is needed:
--        rate_entries  insert            → snapshot every agent in the org for that date
--        agent_deposits insert           → realised row, then refresh that agent
--        agent_deposits delete           → refresh that agent (its realised row cascades)
--        agents balance_usd change       → refresh that agent for today (UTC)
--   6. Seeds today's snapshots from current data. No older history is invented.
--
-- Both tables are written only by the SECURITY DEFINER functions here; clients
-- can read their own organisation's rows and cannot write.
--
-- Business dates are UTC, matching the app (toDateString() and the rate gate).
-- Not added to log_activity(): these rows are derived from agent_deposits,
-- rate_entries and agents, which are already logged.

-- ------------------------------------------------------------
-- 1. The Rate P/L formula
--    NULL when there is no starting rate or nothing is owed, exactly when the
--    Agents page shows no figure. numeric arithmetic; round() is half away
--    from zero (components/agents/profitLoss.ts does the same).
-- ------------------------------------------------------------
create or replace function public.agent_rate_pl(
  p_rate numeric,
  p_basis_rate numeric,
  p_balance_usd numeric
)
returns numeric
language sql
immutable
as $$
  select case
    when p_rate is null or p_basis_rate is null or p_balance_usd is null
      or p_balance_usd <= 0 then null
    else round((p_rate - p_basis_rate) * p_balance_usd, 2)
  end;
$$;

-- ------------------------------------------------------------
-- 2. Daily snapshots
-- ------------------------------------------------------------
create table if not exists public.agent_pl_snapshots (
  id                        uuid primary key default gen_random_uuid(),
  organisation_id           uuid not null references public.organisations (id) on delete cascade,
  agent_id                  uuid not null references public.agents (id) on delete cascade,
  business_date             date not null,
  -- Latest rate_entries.receive_rate for the date when the snapshot was taken.
  receive_rate              numeric(12, 6) not null,
  rate_entry_id             uuid references public.rate_entries (id) on delete set null,
  -- rate_used on the agent's most recent deposit. NULL: no deposit yet.
  basis_rate                numeric(12, 6),
  basis_deposit_id          uuid references public.agent_deposits (id) on delete set null,
  balance_usd               numeric(14, 2) not null,
  -- agent_rate_pl(receive_rate, basis_rate, balance_usd), 0 when that is NULL.
  unrealised_pl             numeric(14, 2) not null,
  previous_date             date,
  previous_unrealised_pl    numeric(14, 2),
  -- Sum of agent_pl_realised.locked_in_pl after previous_date up to business_date.
  locked_in_since_previous  numeric(14, 2) not null default 0,
  -- unrealised_pl − previous_unrealised_pl + locked_in_since_previous.
  -- NULL on the agent's first snapshot.
  change_pl                 numeric(14, 2),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint agent_pl_snapshots_agent_date_key unique (agent_id, business_date)
);

create index if not exists agent_pl_snapshots_org_date_idx
  on public.agent_pl_snapshots (organisation_id, business_date desc);

-- ------------------------------------------------------------
-- 3. Realised (locked-in) P/L, one row per agent deposit
--
--    Just before the payment the agent's P/L was
--      locked_in_pl = agent_rate_pl(payment_rate, basis_rate, balance_before_usd)
--    The payment becomes the new starting rate for the whole balance, so that
--    whole amount leaves the live figure at this moment. It is split into:
--      realised_pl = agent_rate_pl(payment_rate, basis_rate,
--                                  least(amount_paid_usd, balance_before_usd))
--                    the part on the money actually paid;
--      carried_pl  = locked_in_pl − realised_pl
--                    the part on the balance still owed, re-based to the
--                    payment rate (it will move again from there).
-- ------------------------------------------------------------
create table if not exists public.agent_pl_realised (
  id                   uuid primary key default gen_random_uuid(),
  organisation_id      uuid not null references public.organisations (id) on delete cascade,
  agent_id             uuid not null references public.agents (id) on delete cascade,
  deposit_id           uuid not null references public.agent_deposits (id) on delete cascade,
  business_date        date not null,
  paid_at              timestamptz not null,
  amount_received_gbp  numeric(14, 2) not null,
  amount_paid_usd      numeric(14, 2) not null,
  -- rate_used on the deposit before this one. NULL: this was the first deposit.
  basis_rate           numeric(12, 6),
  basis_deposit_id     uuid references public.agent_deposits (id) on delete set null,
  payment_rate         numeric(12, 6) not null,
  balance_before_usd   numeric(14, 2) not null,
  balance_after_usd    numeric(14, 2) not null,
  realised_pl          numeric(14, 2) not null,
  carried_pl           numeric(14, 2) not null,
  locked_in_pl         numeric(14, 2) not null,
  created_at           timestamptz not null default now(),
  constraint agent_pl_realised_deposit_key unique (deposit_id)
);

create index if not exists agent_pl_realised_agent_date_idx
  on public.agent_pl_realised (agent_id, business_date desc);
create index if not exists agent_pl_realised_org_date_idx
  on public.agent_pl_realised (organisation_id, business_date desc);

-- ------------------------------------------------------------
-- RLS: read own organisation; no client writes (triggers write).
-- ------------------------------------------------------------
alter table public.agent_pl_snapshots enable row level security;
alter table public.agent_pl_realised  enable row level security;

drop policy if exists "org_read_agent_pl_snapshots" on public.agent_pl_snapshots;
create policy "org_read_agent_pl_snapshots" on public.agent_pl_snapshots
  for select to authenticated
  using (organisation_id = public.current_org_id());

drop policy if exists "org_read_agent_pl_realised" on public.agent_pl_realised;
create policy "org_read_agent_pl_realised" on public.agent_pl_realised
  for select to authenticated
  using (organisation_id = public.current_org_id());

-- RLS does not cover TRUNCATE; with no write policies the rest is denied anyway.
revoke insert, update, delete, truncate on public.agent_pl_snapshots from anon, authenticated;
revoke insert, update, delete, truncate on public.agent_pl_realised  from anon, authenticated;

-- ------------------------------------------------------------
-- 4. Recompute one agent's snapshot for one business date
--    Uses the same inputs as the Agents page: the latest receive rate entered
--    for the date, the agent's most recent deposit rate, and balance_usd.
--    Writes nothing when no receive rate was entered for the date, or when
--    there is no P/L to show and no snapshot exists yet for that date.
-- ------------------------------------------------------------
create or replace function public.refresh_agent_pl_snapshot(p_agent_id uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org           uuid;
  v_balance       numeric;
  v_rate_id       uuid;
  v_rate          numeric;
  v_basis_id      uuid;
  v_basis_rate    numeric;
  v_pl            numeric;
  v_prev_date     date;
  v_prev_pl       numeric;
  v_locked        numeric := 0;
  v_change        numeric;
begin
  select a.organisation_id, a.balance_usd
    into v_org, v_balance
    from public.agents a
   where a.id = p_agent_id;
  if v_org is null then
    return;
  end if;

  select r.id, r.receive_rate
    into v_rate_id, v_rate
    from public.rate_entries r
   where r.organisation_id = v_org
     and r.date = p_date
   order by r.created_at desc, r.id desc
   limit 1;
  if v_rate_id is null then
    return;
  end if;

  select d.id, d.rate_used
    into v_basis_id, v_basis_rate
    from public.agent_deposits d
   where d.agent_id = p_agent_id
     and d.organisation_id = v_org
   order by d.created_at desc, d.id desc
   limit 1;

  v_pl := public.agent_rate_pl(v_rate, v_basis_rate, v_balance);

  if v_pl is null and not exists (
    select 1 from public.agent_pl_snapshots s
     where s.agent_id = p_agent_id and s.business_date = p_date
  ) then
    return;
  end if;
  v_pl := coalesce(v_pl, 0);

  select s.business_date, s.unrealised_pl
    into v_prev_date, v_prev_pl
    from public.agent_pl_snapshots s
   where s.agent_id = p_agent_id
     and s.business_date < p_date
   order by s.business_date desc
   limit 1;

  if v_prev_date is not null then
    select coalesce(sum(x.locked_in_pl), 0)
      into v_locked
      from public.agent_pl_realised x
     where x.agent_id = p_agent_id
       and x.business_date > v_prev_date
       and x.business_date <= p_date;
    v_change := v_pl - v_prev_pl + v_locked;
  end if;

  insert into public.agent_pl_snapshots as s (
    organisation_id, agent_id, business_date,
    receive_rate, rate_entry_id, basis_rate, basis_deposit_id, balance_usd,
    unrealised_pl, previous_date, previous_unrealised_pl,
    locked_in_since_previous, change_pl
  ) values (
    v_org, p_agent_id, p_date,
    v_rate, v_rate_id, v_basis_rate, v_basis_id, v_balance,
    v_pl, v_prev_date, v_prev_pl,
    v_locked, v_change
  )
  on conflict (agent_id, business_date) do update set
    organisation_id          = excluded.organisation_id,
    receive_rate             = excluded.receive_rate,
    rate_entry_id            = excluded.rate_entry_id,
    basis_rate               = excluded.basis_rate,
    basis_deposit_id         = excluded.basis_deposit_id,
    balance_usd              = excluded.balance_usd,
    unrealised_pl            = excluded.unrealised_pl,
    previous_date            = excluded.previous_date,
    previous_unrealised_pl   = excluded.previous_unrealised_pl,
    locked_in_since_previous = excluded.locked_in_since_previous,
    change_pl                = excluded.change_pl,
    updated_at               = now();
end;
$$;

-- Internal: only the triggers below call it.
revoke execute on function public.refresh_agent_pl_snapshot(uuid, date) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 5a. Receive rate entered (or re-entered): snapshot every agent for that date
-- ------------------------------------------------------------
create or replace function public.agent_pl_on_rate_entry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_agent_pl_snapshot(a.id, NEW.date)
     from public.agents a
    where a.organisation_id = NEW.organisation_id;
  return null;
end;
$$;

drop trigger if exists agent_pl_on_rate_entry on public.rate_entries;
create trigger agent_pl_on_rate_entry
  after insert on public.rate_entries
  for each row execute function public.agent_pl_on_rate_entry();

-- ------------------------------------------------------------
-- 5b. Agent pays (agent deposit recorded): lock in the P/L, refresh snapshot
--     The balance before the payment is taken from the deposit row itself
--     (new_agent_balance_usd + amount_usd_equivalent), because the app updates
--     agents.balance_usd in a separate request after inserting the deposit.
-- ------------------------------------------------------------
create or replace function public.agent_pl_on_deposit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_basis_id    uuid;
  v_basis_rate  numeric;
  v_before      numeric;
  v_locked      numeric;
  v_realised    numeric;
begin
  if NEW.organisation_id is null then
    return null;
  end if;

  select d.id, d.rate_used
    into v_basis_id, v_basis_rate
    from public.agent_deposits d
   where d.agent_id = NEW.agent_id
     and d.organisation_id = NEW.organisation_id
     and d.id <> NEW.id
     and d.created_at <= NEW.created_at
   order by d.created_at desc, d.id desc
   limit 1;

  v_before   := NEW.new_agent_balance_usd + NEW.amount_usd_equivalent;
  v_locked   := coalesce(public.agent_rate_pl(NEW.rate_used, v_basis_rate, v_before), 0);
  v_realised := coalesce(public.agent_rate_pl(
                  NEW.rate_used, v_basis_rate, least(NEW.amount_usd_equivalent, v_before)
                ), 0);

  insert into public.agent_pl_realised (
    organisation_id, agent_id, deposit_id, business_date, paid_at,
    amount_received_gbp, amount_paid_usd,
    basis_rate, basis_deposit_id, payment_rate,
    balance_before_usd, balance_after_usd,
    realised_pl, carried_pl, locked_in_pl
  ) values (
    NEW.organisation_id, NEW.agent_id, NEW.id, NEW.date, NEW.created_at,
    NEW.amount_received_gbp, NEW.amount_usd_equivalent,
    v_basis_rate, v_basis_id, NEW.rate_used,
    v_before, NEW.new_agent_balance_usd,
    v_realised, v_locked - v_realised, v_locked
  )
  on conflict (deposit_id) do nothing;

  perform public.refresh_agent_pl_snapshot(NEW.agent_id, NEW.date);
  return null;
end;
$$;

drop trigger if exists agent_pl_on_deposit on public.agent_deposits;
create trigger agent_pl_on_deposit
  after insert on public.agent_deposits
  for each row execute function public.agent_pl_on_deposit();

-- A deleted deposit takes its realised row with it (FK cascade); bring today's
-- snapshot back in line.
create or replace function public.agent_pl_on_deposit_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_agent_pl_snapshot(OLD.agent_id, (now() at time zone 'utc')::date);
  return null;
end;
$$;

drop trigger if exists agent_pl_on_deposit_delete on public.agent_deposits;
create trigger agent_pl_on_deposit_delete
  after delete on public.agent_deposits
  for each row execute function public.agent_pl_on_deposit_delete();

-- ------------------------------------------------------------
-- 5c. Balance changed (after a deposit, or edited by hand): refresh today
-- ------------------------------------------------------------
create or replace function public.agent_pl_on_balance_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_agent_pl_snapshot(NEW.id, (now() at time zone 'utc')::date);
  return null;
end;
$$;

drop trigger if exists agent_pl_on_balance_change on public.agents;
create trigger agent_pl_on_balance_change
  after update of balance_usd on public.agents
  for each row
  when (old.balance_usd is distinct from new.balance_usd)
  execute function public.agent_pl_on_balance_change();

-- ------------------------------------------------------------
-- 6. Seed today's snapshots (only where today's receive rate is entered)
-- ------------------------------------------------------------
select public.refresh_agent_pl_snapshot(a.id, (now() at time zone 'utc')::date)
  from public.agents a
 where exists (
   select 1 from public.rate_entries r
    where r.organisation_id = a.organisation_id
      and r.date = (now() at time zone 'utc')::date
 );
