-- 026_agent_deposit_send_rate.sql
-- Agent deposits are now converted at the day's SEND rate (rate_used,
-- rate_type = 'send'). They used the receive rate before.
--
-- The agents' Rate P/L compares the rate at the last deposit with today's
-- RECEIVE rate. To keep that like for like, each new deposit also keeps the
-- receive rate of its day in pl_basis_rate, and the P/L functions read that
-- instead of rate_used. Otherwise the gap between the two rates would show up
-- as profit or loss that never happened.
--
-- Existing deposits are left alone: pl_basis_rate stays NULL and rate_used
-- counts, exactly as before. No stored P/L row changes.
--
-- Safe to run more than once. Run BEFORE deploying the matching app version.

begin;

alter table public.agent_deposits
  add column if not exists pl_basis_rate numeric(12, 6)
    check (pl_basis_rate > 0);

comment on column public.agent_deposits.pl_basis_rate is
  'Receive rate of the day, set by the database on send-rate deposits. Rate P/L uses coalesce(pl_basis_rate, rate_used).';

-- ------------------------------------------------------------
-- 1. Fill pl_basis_rate. The database decides it, whatever the client sends.
--    Without a receive rate for the day it stays NULL (rate_used counts).
-- ------------------------------------------------------------
create or replace function public.agent_deposit_set_pl_basis()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  NEW.pl_basis_rate := null;
  if NEW.rate_type = 'send' then
    select r.receive_rate
      into NEW.pl_basis_rate
      from public.rate_entries r
     where r.organisation_id = NEW.organisation_id
       and r.date = NEW.date
     order by r.created_at desc, r.id desc
     limit 1;
  end if;
  return NEW;
end;
$$;

drop trigger if exists agent_deposit_set_pl_basis on public.agent_deposits;
create trigger agent_deposit_set_pl_basis
  before insert on public.agent_deposits
  for each row execute function public.agent_deposit_set_pl_basis();

-- ------------------------------------------------------------
-- 2. Daily snapshot (023's function, reading pl_basis_rate)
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

  select d.id, coalesce(d.pl_basis_rate, d.rate_used)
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
       and x.business_date <= p_date
       and not x.backfilled;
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

-- Internal: only the triggers call it (as in 021).
revoke execute on function public.refresh_agent_pl_snapshot(uuid, date) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 3. P/L locked in when an agent pays (021's function, reading pl_basis_rate)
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
  v_payment_rate numeric := coalesce(NEW.pl_basis_rate, NEW.rate_used);
begin
  if NEW.organisation_id is null then
    return null;
  end if;

  select d.id, coalesce(d.pl_basis_rate, d.rate_used)
    into v_basis_id, v_basis_rate
    from public.agent_deposits d
   where d.agent_id = NEW.agent_id
     and d.organisation_id = NEW.organisation_id
     and d.id <> NEW.id
     and d.created_at <= NEW.created_at
   order by d.created_at desc, d.id desc
   limit 1;

  v_before   := NEW.new_agent_balance_usd + NEW.amount_usd_equivalent;
  v_locked   := coalesce(public.agent_rate_pl(v_payment_rate, v_basis_rate, v_before), 0);
  v_realised := coalesce(public.agent_rate_pl(
                  v_payment_rate, v_basis_rate, least(NEW.amount_usd_equivalent, v_before)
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
    v_basis_rate, v_basis_id, v_payment_rate,
    v_before, NEW.new_agent_balance_usd,
    v_realised, v_locked - v_realised, v_locked
  )
  on conflict (deposit_id) do nothing;

  perform public.refresh_agent_pl_snapshot(NEW.agent_id, NEW.date);
  return null;
end;
$$;

notify pgrst, 'reload schema';

commit;
