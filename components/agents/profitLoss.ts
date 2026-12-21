/**
 * Rate profit/loss for an agent ("Rate P/L" on the Agents page).
 *
 * The office is in the UK, holds pounds and converts them to dollars at the
 * rate on the day. What the agent owes (USD) was taken at the rate on the
 * agent's most recent deposit, so it stands for
 *
 *   pounds = outstanding balance (USD) ÷ rate on the last deposit
 *
 * "Rate on the last deposit" is always the RECEIVE rate of that day, so it is
 * compared like for like with today's receive rate. Deposits themselves are
 * converted at the send rate (rate_used); the receive rate of the day is kept
 * next to it in agent_deposits.pl_basis_rate (migration 026). Older deposits
 * have no pl_basis_rate because their rate_used is the receive rate.
 *
 * and the gain or loss is those pounds converted at today's rate instead:
 *
 *   P/L (USD) = pounds × (today's receive rate − rate on the last deposit)
 *             = balance × (today's rate − deposit rate) ÷ deposit rate
 *
 * A higher rate today is a gain. Rates are USD per GBP.
 *
 * It is only shown when there is a receive rate for today, the agent has at
 * least one deposit (with a rate above zero), and the agent owes more than zero.
 *
 * The same formula is stored each day in agent_pl_snapshots
 * (public.agent_rate_pl(), migration 022); see profitLossHistory.ts for the
 * stored history and plHistoryCsv.ts for the downloadable daily history.
 *
 * Pure functions only: no Supabase, no React. Shared by the Agents page (the
 * headline number), the agent detail view, and HQ Collections
 * (components/cash-in-transit/profitLoss.ts).
 */

/**
 * A decimal read from Postgres numeric(_, decimals) as an exact scaled integer.
 * toFixed recovers the stored decimal digits from the double.
 */
function toScaled(value: number, decimals: number): bigint {
  return BigInt(value.toFixed(decimals).replace(".", ""));
}

/**
 * A starting rate the formula can divide by: finite and above zero at 6
 * decimals (numeric(12, 6)), as public.agent_rate_pl() checks with
 * round(basis, 6) > 0.
 */
export function isUsableBasisRate(rate: number | null | undefined): rate is number {
  return rate != null && Number.isFinite(rate) && toScaled(rate, 6) > BigInt(0);
}

/**
 * n / d (d > 0) rounded half away from zero, as an exact fraction. Same as
 * sign(n) * div(2 * abs(n) + d, 2 * d) in public.agent_rate_pl().
 */
function divRoundHalfAway(n: bigint, d: bigint): bigint {
  const q = n / d; // truncates toward zero
  const r = n % d;
  const absR = r < BigInt(0) ? -r : r;
  if (absR * BigInt(2) >= d) return n < BigInt(0) ? q - BigInt(1) : q + BigInt(1);
  return q;
}

/**
 * Rate P/L in whole cents, with exact decimal arithmetic. Rates are
 * numeric(12, 6) and balances numeric(14, 2) in the database; the inputs are
 * read at those scales (6 and 2 decimals).
 *
 * With r, b the rates in millionths and B the balance in cents (all integers):
 *
 *   cents = B × (r − b) ÷ b      as an exact fraction,
 *
 * rounded ONCE, to the nearest cent, half away from zero. Nothing is rounded
 * before that (the pound amount is never rounded for the maths). This is
 * exactly public.agent_rate_pl() in migration 022, which does the same integer
 * division with div(), so the live figure and the stored daily snapshots
 * always agree to the cent.
 *
 * basisRate must pass isUsableBasisRate (callers return null otherwise).
 */
export function rateProfitLossCents(rate: number, basisRate: number, balanceUsd: number): number {
  if (!isUsableBasisRate(basisRate)) {
    throw new RangeError("rateProfitLossCents: basis rate must be above zero");
  }
  const basisMicro = toScaled(basisRate, 6);
  const diffMicro = toScaled(rate, 6) - basisMicro;
  const numerator = toScaled(balanceUsd, 2) * diffMicro; // cents × millionths
  return Number(divRoundHalfAway(numerator, basisMicro));
}

/**
 * The pounds an outstanding USD balance stands for at the starting rate
 * (balance ÷ rate). For display only; the P/L maths never rounds it.
 */
export function poundsAtRate(balanceUsd: number, rate: number | null): number | null {
  if (!isUsableBasisRate(rate)) return null;
  return balanceUsd / rate;
}

function ts(iso: string): number {
  return new Date(iso).getTime();
}

/**
 * The headline Rate P/L for one agent. Returns null when it cannot be computed.
 */
export function computeRateProfitLoss(
  balanceUsd: number,
  lastDepositRate: number | null,
  todayReceiveRate: number | null
): number | null {
  if (
    todayReceiveRate == null ||
    lastDepositRate == null ||
    !isUsableBasisRate(lastDepositRate) ||
    !(balanceUsd > 0)
  ) {
    return null;
  }
  return rateProfitLossCents(todayReceiveRate, lastDepositRate, balanceUsd) / 100;
}

/** A deposit row as the P/L needs it. pl_basis_rate is absent before migration 026. */
export interface DepositRateRow {
  rate_used: number | string;
  pl_basis_rate?: number | string | null;
}

/** The rate a deposit counts at for Rate P/L (see the note at the top). */
export function depositBasisRate(d: DepositRateRow): number {
  return Number(d.pl_basis_rate ?? d.rate_used);
}

/**
 * P/L starting rate of each agent's most recent deposit (by created_at), keyed by agent id.
 * On a created_at tie the first row wins, matching the previous inline logic
 * that read rows ordered by created_at descending.
 */
export function latestDepositRateByAgent(
  deposits: (DepositRateRow & { agent_id: string; created_at: string })[]
): Record<string, number> {
  const latest: Record<string, { rate: number; createdAt: string }> = {};
  for (const d of deposits) {
    const current = latest[d.agent_id];
    if (!current || ts(d.created_at) > ts(current.createdAt)) {
      latest[d.agent_id] = { rate: depositBasisRate(d), createdAt: d.created_at };
    }
  }
  const out: Record<string, number> = {};
  for (const [agentId, v] of Object.entries(latest)) out[agentId] = v.rate;
  return out;
}
