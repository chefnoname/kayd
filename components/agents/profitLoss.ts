/**
 * Rate profit/loss for an agent ("Rate P/L" on the Agents page).
 *
 * The figure is a mark-to-market of what the agent still owes:
 *
 *   P/L = (today's receive rate − rate used on the agent's most recent deposit)
 *         × outstanding balance (USD)
 *
 * It is only shown when there is a receive rate for today, the agent has at
 * least one deposit, and the agent owes more than zero.
 *
 * The breakdown splits that same figure into one entry per receive-rate change
 * since the most recent deposit. Each entry is (new rate − previous rate) ×
 * outstanding balance. The rate changes chain from the deposit rate to today's
 * rate, so the entries always add up to the headline figure (to the cent).
 *
 * Pure functions only: no Supabase, no React. Shared by the Agents page (the
 * headline number) and AgentDetailPanel (the breakdown).
 */

export interface RatePoint {
  /** Receive rate (USD per GBP). */
  rate: number;
  /** Business date the rate was entered for (YYYY-MM-DD). */
  date: string;
  /** ISO timestamp the rate was entered. Used for ordering. */
  createdAt: string;
}

export interface DepositAnchor {
  /** Rate used on the deposit. */
  rate: number;
  date: string;
  createdAt: string;
  amountReceivedGbp: number;
  amountUsdEquivalent: number;
}

export type ProfitLossStatus = "ok" | "no_rate_today" | "no_deposit" | "no_balance";

export interface ProfitLossEntry {
  date: string;
  createdAt: string;
  fromRate: number;
  toRate: number;
  rateChange: number;
  balanceUsd: number;
  /** Gain (positive) or loss (negative) for this rate change, in cents-rounded USD. */
  amount: number;
}

export interface ProfitLossBreakdown {
  status: ProfitLossStatus;
  /** Same value as computeRateProfitLoss for the same inputs. */
  total: number | null;
  /** Newest first. Empty unless status is "ok". */
  entries: ProfitLossEntry[];
}

function toCents(rateDiff: number, balanceUsd: number): number {
  // Same floating-point operations, in the same order, as the headline formula,
  // so the final cumulative value is identical to computeRateProfitLoss.
  return Math.round(rateDiff * balanceUsd * 100);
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
  if (todayReceiveRate == null || lastDepositRate == null || !(balanceUsd > 0)) {
    return null;
  }
  return toCents(todayReceiveRate - lastDepositRate, balanceUsd) / 100;
}

/**
 * Rate of each agent's most recent deposit (by created_at), keyed by agent id.
 * On a created_at tie the first row wins, matching the previous inline logic
 * that read rows ordered by created_at descending.
 */
export function latestDepositRateByAgent(
  deposits: { agent_id: string; rate_used: number | string; created_at: string }[]
): Record<string, number> {
  const latest: Record<string, { rate: number; createdAt: string }> = {};
  for (const d of deposits) {
    const current = latest[d.agent_id];
    if (!current || ts(d.created_at) > ts(current.createdAt)) {
      latest[d.agent_id] = { rate: Number(d.rate_used), createdAt: d.created_at };
    }
  }
  const out: Record<string, number> = {};
  for (const [agentId, v] of Object.entries(latest)) out[agentId] = v.rate;
  return out;
}

/**
 * Break the headline Rate P/L into dated entries that add up to it.
 *
 * @param rateEntries receive-rate entries for the organisation; any order, may
 *   include entries outside the window (they are filtered here).
 */
export function buildRateProfitLossBreakdown(input: {
  balanceUsd: number;
  lastDeposit: DepositAnchor | null;
  todayRate: RatePoint | null;
  rateEntries: RatePoint[];
}): ProfitLossBreakdown {
  const { balanceUsd, lastDeposit, todayRate, rateEntries } = input;

  const total = computeRateProfitLoss(
    balanceUsd,
    lastDeposit ? lastDeposit.rate : null,
    todayRate ? todayRate.rate : null
  );

  if (!lastDeposit) return { status: "no_deposit", total, entries: [] };
  if (!todayRate) return { status: "no_rate_today", total, entries: [] };
  if (!(balanceUsd > 0)) return { status: "no_balance", total, entries: [] };

  const start = ts(lastDeposit.createdAt);
  const end = ts(todayRate.createdAt);

  // Rate entries made after the deposit, up to and including today's rate.
  const path = rateEntries
    .filter((e) => {
      const t = ts(e.createdAt);
      return t > start && t < end;
    })
    .sort((a, b) => ts(a.createdAt) - ts(b.createdAt));
  path.push(todayRate);

  const entries: ProfitLossEntry[] = [];
  let prevRate = lastDeposit.rate;
  let prevCents = 0;
  for (let i = 0; i < path.length; i++) {
    const point = path[i];
    if (point.rate === prevRate) continue;
    // Cumulative rounding: each entry is the change in the running total, so
    // the cents always add up exactly to the headline figure.
    const cumCents = toCents(point.rate - lastDeposit.rate, balanceUsd);
    entries.push({
      date: point.date,
      createdAt: point.createdAt,
      fromRate: prevRate,
      toRate: point.rate,
      rateChange: point.rate - prevRate,
      balanceUsd,
      amount: (cumCents - prevCents) / 100,
    });
    prevRate = point.rate;
    prevCents = cumCents;
  }

  entries.reverse();
  return { status: "ok", total, entries };
}
