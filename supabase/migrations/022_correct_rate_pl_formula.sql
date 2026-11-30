-- 022_correct_rate_pl_formula.sql
-- Correct the agent Rate P/L formula (owner-approved) and recompute the stored
-- history from migration 021 with it.
--
-- The office is in the UK, holds pounds and converts them to dollars at the
-- rate on the day. The gain or loss comes from the POUNDS being converted:
-- what the agent owes (USD) was taken at the starting rate (the rate on the
-- agent's last deposit), so it stands for balance_usd / basis_rate pounds, and
--
--   P/L (USD) = (balance_usd / basis_rate) × (rate − basis_rate)
--
-- (was: (rate − basis_rate) × balance_usd). A higher rate is still a gain.
-- Example: owes $10,000 taken at 1.2500, today 1.2900:
--   £8,000 × 0.04 = +$320.00 (was +$400.00).
--
-- Exact rounding rule (identical in components/agents/profitLoss.ts,
-- rateProfitLossCents):
--   inputs read at their column scales: rates to 6 decimals, balance to 2;
--   with r, b the rates in millionths and B the balance in cents (integers),
--     cents = B × (r − b) / b   as an exact fraction,
--   rounded once to the nearest cent, half away from zero, computed with
--   integer div() so no numeric-division scale or intermediate rounding is
--   involved: sign(n) × div(2|n| + b, 2b) with n = B × (r − b).
--
-- Only agent_rate_pl() embeds the maths. refresh_agent_pl_snapshot() and the
-- deposit trigger agent_pl_on_deposit() (locked_in / realised / carried) call
-- it, so replacing it corrects them too; realised + carried = locked in still
-- holds because carried is stored as locked_in − realised.
--
-- Then every stored row is recomputed from its own stored inputs:
--   agent_pl_realised:  locked_in_pl, realised_pl, carried_pl
--   agent_pl_snapshots: unrealised_pl; then, per agent in date order,
--                       previous_date, previous_unrealised_pl,
--                       locked_in_since_previous and change_pl.
-- Safe to run more than once: rows already correct are not touched.

begin;

-- ------------------------------------------------------------
-- 1. The corrected formula (same signature as 021)
--    NULL when the rate, starting rate or balance is missing, when nothing is
--    owed, or when the starting rate is not above zero.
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
      or p_balance_usd <= 0 or round(p_basis_rate, 6) <= 0 then null
    -- nullif: never divide by zero, even if the planner folds constants
    else round(sign(v.n) * div(2 * abs(v.n) + v.d, 2 * nullif(v.d, 0)) / 100, 2)
  end
  from (
    select
      -- n = balance in cents × (rate − basis) in millionths (an integer)
      (round(p_balance_usd, 2) * 100)
        * ((round(p_rate, 6) - round(p_basis_rate, 6)) * 1000000) as n,
      -- d = basis rate in millionths (an integer)
      round(p_basis_rate, 6) * 1000000 as d
  ) v;
$$;

-- ------------------------------------------------------------
-- 2. Realised rows: recompute from the stored inputs
--    locked_in = agent_rate_pl(payment_rate, basis_rate, balance_before_usd)
--    realised  = agent_rate_pl(payment_rate, basis_rate,
--                              least(amount_paid_usd, balance_before_usd))
--    carried   = locked_in − realised
--    (0 where the function gives NULL, as the deposit trigger stores them.)
-- ------------------------------------------------------------
with calc as (
  select
    x.id,
    coalesce(public.agent_rate_pl(x.payment_rate, x.basis_rate, x.balance_before_usd), 0)
      as locked_in,
    coalesce(public.agent_rate_pl(
      x.payment_rate, x.basis_rate, least(x.amount_paid_usd, x.balance_before_usd)
    ), 0) as realised
  from public.agent_pl_realised x
)
update public.agent_pl_realised x
   set locked_in_pl = c.locked_in,
       realised_pl  = c.realised,
       carried_pl   = c.locked_in - c.realised
  from calc c
 where x.id = c.id
   and (x.locked_in_pl, x.realised_pl, x.carried_pl)
       is distinct from (c.locked_in, c.realised, c.locked_in - c.realised);

-- ------------------------------------------------------------
-- 3. Snapshots: unrealised_pl from the stored rate, starting rate and balance
-- ------------------------------------------------------------
update public.agent_pl_snapshots s
   set unrealised_pl = coalesce(public.agent_rate_pl(s.receive_rate, s.basis_rate, s.balance_usd), 0),
       updated_at    = now()
 where s.unrealised_pl
       is distinct from coalesce(public.agent_rate_pl(s.receive_rate, s.basis_rate, s.balance_usd), 0);

-- ------------------------------------------------------------
-- 4. Snapshots: the day-on-day chain, per agent in date order
--    Same rules as refresh_agent_pl_snapshot(): previous = the agent's latest
--    snapshot before this date; locked_in_since_previous = realised
--    locked_in_pl after the previous date up to this date (0 on the first
--    snapshot); change = unrealised − previous unrealised + locked in since
--    (NULL on the first snapshot).
-- ------------------------------------------------------------
with ordered as (
  select
    s.id,
    s.agent_id,
    s.business_date,
    s.unrealised_pl,
    lag(s.business_date) over w as prev_date,
    lag(s.unrealised_pl) over w as prev_pl
  from public.agent_pl_snapshots s
  window w as (partition by s.agent_id order by s.business_date)
),
calc as (
  select
    o.id,
    o.prev_date,
    o.prev_pl,
    case when o.prev_date is null then 0 else coalesce((
      select sum(x.locked_in_pl)
        from public.agent_pl_realised x
       where x.agent_id = o.agent_id
         and x.business_date > o.prev_date
         and x.business_date <= o.business_date
    ), 0) end as locked,
    o.unrealised_pl
  from ordered o
)
update public.agent_pl_snapshots s
   set previous_date            = c.prev_date,
       previous_unrealised_pl   = c.prev_pl,
       locked_in_since_previous = c.locked,
       change_pl                = case when c.prev_date is null then null
                                       else c.unrealised_pl - c.prev_pl + c.locked end,
       updated_at               = now()
  from calc c
 where s.id = c.id
   and (s.previous_date, s.previous_unrealised_pl, s.locked_in_since_previous, s.change_pl)
       is distinct from (
         c.prev_date, c.prev_pl, c.locked,
         case when c.prev_date is null then null
              else c.unrealised_pl - c.prev_pl + c.locked end
       );

commit;
