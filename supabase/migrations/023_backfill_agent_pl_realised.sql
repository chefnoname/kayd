-- 023_backfill_agent_pl_realised.sql
-- Locked-in Rate P/L for agent deposits made before migration 021.
--
-- The agent detail view now shows, per deposit in "Recent agent deposits", the
-- gain or loss on the money paid in that deposit (agent_pl_realised.realised_pl).
-- agent_pl_realised rows are written by the agent_pl_on_deposit trigger (021),
-- so deposits recorded before 021 went live have none. This inserts them.
--
-- 1. agent_pl_realised.backfilled: true on the rows this migration inserts.
-- 2. One row per agent_deposits row with an organisation and no realised row,
--    derived exactly as agent_pl_on_deposit() does (021, with the formula
--    corrected in 022, which is public.agent_rate_pl()):
--      basis           = the same agent's previous deposit: same agent and
--                        organisation, another id, created_at <= this one's,
--                        latest by created_at desc, id desc
--      balance_before  = new_agent_balance_usd + amount_usd_equivalent
--      locked_in       = agent_rate_pl(rate_used, basis rate, balance_before), 0 if NULL
--      realised        = agent_rate_pl(rate_used, basis rate,
--                                      least(amount_usd_equivalent, balance_before)), 0 if NULL
--      carried         = locked_in − realised
--      business_date   = the deposit's date; paid_at = its created_at
--    (One difference that cannot be avoided: the trigger saw only the deposits
--    that existed at insert time; here every remaining deposit is visible. It
--    only matters for two deposits of one agent with the same created_at.)
-- 3. refresh_agent_pl_snapshot() leaves backfilled rows out of
--    locked_in_since_previous. Why:
--
--    A snapshot's change_pl = unrealised − previous snapshot's unrealised +
--    locked_in_since_previous, where locked_in_since_previous sums the
--    payments dated after the previous snapshot's date, up to this one's. A
--    payment's locked-in P/L belongs there only if it happened AFTER the
--    previous snapshot was worked out; otherwise that snapshot already used
--    the payment's rate as its starting rate and its balance after the
--    payment, and adding the locked-in amount again would count it twice.
--
--    Every backfilled deposit was recorded before 021 went live, so before
--    every stored snapshot was taken (stored history began on 30 Nov 2026,
--    and today's snapshots are each agent's first, with change_pl NULL). So
--    no backfilled row may ever count. Without this step, a backfilled
--    deposit dated today (recorded this morning before 021) would be added to
--    today's change as soon as anything gives today's snapshot a previous one
--    (e.g. a receive rate entered late for an earlier date) and the snapshot
--    is refreshed (a rate entry, payment or balance change): today's stored
--    "change" would then be wrong by that deposit's locked-in amount. The same
--    goes for any pre-021 deposit dated in the future.
--
--    For the same reason no existing snapshot row is changed here: their
--    locked_in_since_previous / change_pl were computed without these rows,
--    which is exactly what step 3 keeps.
--
--    Note: 022's one-off chain recompute (section 4) sums every realised row.
--    Do not re-run 022 after this migration.
--
-- Safe to run more than once: rows that exist are skipped (on conflict do
-- nothing), the column and function are created idempotently.
-- Not added to log_activity(): derived from agent_deposits, already logged.

begin;

-- ------------------------------------------------------------
-- 1. Mark backfilled rows
-- ------------------------------------------------------------
alter table public.agent_pl_realised
  add column if not exists backfilled boolean not null default false;

comment on column public.agent_pl_realised.backfilled is
  'Inserted by migration 023 for a deposit recorded before 021; never counted in agent_pl_snapshots.locked_in_since_previous.';

-- ------------------------------------------------------------
-- 2. Backfill, same derivation as agent_pl_on_deposit()
-- ------------------------------------------------------------
insert into public.agent_pl_realised (
  organisation_id, agent_id, deposit_id, business_date, paid_at,
  amount_received_gbp, amount_paid_usd,
  basis_rate, basis_deposit_id, payment_rate,
  balance_before_usd, balance_after_usd,
  realised_pl, carried_pl, locked_in_pl,
  backfilled
)
select
  d.organisation_id, d.agent_id, d.id, d.date, d.created_at,
  d.amount_received_gbp, d.amount_usd_equivalent,
  b.basis_rate, b.basis_id, d.rate_used,
  bal.before_usd, d.new_agent_balance_usd,
  pl.realised, pl.locked_in - pl.realised, pl.locked_in,
  true
from public.agent_deposits d
left join lateral (
  select p.id as basis_id, p.rate_used as basis_rate
    from public.agent_deposits p
   where p.agent_id = d.agent_id
     and p.organisation_id = d.organisation_id
     and p.id <> d.id
     and p.created_at <= d.created_at
   order by p.created_at desc, p.id desc
   limit 1
) b on true
cross join lateral (
  select d.new_agent_balance_usd + d.amount_usd_equivalent as before_usd
) bal
cross join lateral (
  select
    coalesce(public.agent_rate_pl(d.rate_used, b.basis_rate, bal.before_usd), 0) as locked_in,
    coalesce(public.agent_rate_pl(
      d.rate_used, b.basis_rate, least(d.amount_usd_equivalent, bal.before_usd)
    ), 0) as realised
) pl
where d.organisation_id is not null
  and not exists (
    select 1 from public.agent_pl_realised x where x.deposit_id = d.id
  )
on conflict (deposit_id) do nothing;

-- ------------------------------------------------------------
-- 3. Snapshots never count backfilled rows as locked in since the previous day
--    (021's function with one added condition: "and not x.backfilled").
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

commit;
