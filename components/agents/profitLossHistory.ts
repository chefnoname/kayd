/**
 * Stored Rate P/L history for an agent (tables from migration 021).
 *
 *  - agent_pl_snapshots: one row per agent per business date, written by the
 *    database when the day's receive rate is entered and refreshed when the
 *    agent pays or the balance changes. unrealised_pl is the same figure as
 *    the Agents page's Rate P/L; change_pl is how much it moved since the
 *    previous snapshot, counting anything locked in by a payment in between.
 *  - agent_pl_realised: one row per agent deposit (the agent paying). The P/L
 *    the agent was at just before paying is locked in at the payment rate.
 *
 * Every figure uses the Rate P/L formula from profitLoss.ts (migration 022):
 * pounds (USD balance ÷ starting rate) × (rate − starting rate). For a payment
 * that is balance_before ÷ basis_rate × (payment_rate − basis_rate) locked in,
 * of which amount_paid ÷ basis_rate × (payment_rate − basis_rate) is realised
 * and the rest is carried on the balance still owed.
 *
 * Pure functions only: no Supabase, no React.
 */

export interface PlSnapshot {
  businessDate: string;
  receiveRate: number;
  basisRate: number | null;
  balanceUsd: number;
  unrealisedPl: number;
  previousDate: string | null;
  lockedInSincePrevious: number;
  /** Null on the agent's first snapshot. */
  changePl: number | null;
  updatedAt: string;
}

export interface PlRealised {
  id: string;
  businessDate: string;
  paidAt: string;
  amountReceivedGbp: number;
  amountPaidUsd: number;
  /** Rate of the deposit before this one. Null when this was the first. */
  basisRate: number | null;
  paymentRate: number;
  balanceBeforeUsd: number;
  balanceAfterUsd: number;
  /** P/L on the money actually paid. */
  realisedPl: number;
  /** P/L on the balance still owed, re-based to the payment rate. */
  carriedPl: number;
  /** realisedPl + carriedPl: the whole position closed at the payment rate. */
  lockedInPl: number;
}

export type PlHistoryItem =
  | { kind: "day"; key: string; date: string; snapshot: PlSnapshot }
  | { kind: "payment"; key: string; date: string; realised: PlRealised };

export interface PlHistorySummary {
  /** The live figure (same as the Agents table). */
  currentUnrealised: number | null;
  /** Today's stored snapshot, if one exists. */
  today: PlSnapshot | null;
  /** True when today's stored figure differs from the live one. */
  mismatch: boolean;
  totalLockedIn: number;
  totalRealised: number;
  totalCarried: number;
  paymentCount: number;
  /** Earliest snapshot or payment date loaded. */
  trackingSince: string | null;
}

const num = (v: unknown): number => Number(v);
const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));
const cents = (n: number): number => Math.round(n * 100);

export function mapSnapshotRow(r: any): PlSnapshot {
  return {
    businessDate: r.business_date,
    receiveRate: num(r.receive_rate),
    basisRate: numOrNull(r.basis_rate),
    balanceUsd: num(r.balance_usd),
    unrealisedPl: num(r.unrealised_pl),
    previousDate: r.previous_date ?? null,
    lockedInSincePrevious: num(r.locked_in_since_previous ?? 0),
    changePl: numOrNull(r.change_pl),
    updatedAt: r.updated_at,
  };
}

export function mapRealisedRow(r: any): PlRealised {
  return {
    id: r.id,
    businessDate: r.business_date,
    paidAt: r.paid_at,
    amountReceivedGbp: num(r.amount_received_gbp),
    amountPaidUsd: num(r.amount_paid_usd),
    basisRate: numOrNull(r.basis_rate),
    paymentRate: num(r.payment_rate),
    balanceBeforeUsd: num(r.balance_before_usd),
    balanceAfterUsd: num(r.balance_after_usd),
    realisedPl: num(r.realised_pl),
    carriedPl: num(r.carried_pl),
    lockedInPl: num(r.locked_in_pl),
  };
}

/**
 * Daily positions and payments in one list, newest first. On the same date the
 * day row comes first: it shows the position at the end of that day, after any
 * payment made that day. Payments on one date are newest first.
 */
export function buildPlHistory(snapshots: PlSnapshot[], realised: PlRealised[]): PlHistoryItem[] {
  const items: (PlHistoryItem & { order: number; at: number })[] = [
    ...snapshots.map((s) => ({
      kind: "day" as const,
      key: `day-${s.businessDate}`,
      date: s.businessDate,
      snapshot: s,
      order: 1,
      at: 0,
    })),
    ...realised.map((r) => ({
      kind: "payment" as const,
      key: `payment-${r.id}`,
      date: r.businessDate,
      realised: r,
      order: 0,
      at: new Date(r.paidAt).getTime(),
    })),
  ];
  items.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.order !== b.order) return b.order - a.order;
    return b.at - a.at;
  });
  return items.map((item) => {
    if (item.kind === "day") {
      return { kind: "day", key: item.key, date: item.date, snapshot: item.snapshot };
    }
    return { kind: "payment", key: item.key, date: item.date, realised: item.realised };
  });
}

/**
 * Only the items on the `days` most recent dates that have any item (daily
 * positions and payments alike). Keeps buildPlHistory's order.
 */
export function lastBusinessDays(items: PlHistoryItem[], days: number): PlHistoryItem[] {
  const dates = Array.from(new Set(items.map((i) => i.date)))
    .sort()
    .reverse()
    .slice(0, Math.max(0, days));
  const keep = new Set(dates);
  return items.filter((i) => keep.has(i.date));
}

export function summarisePlHistory(input: {
  snapshots: PlSnapshot[];
  realised: PlRealised[];
  liveTotal: number | null;
  today: string;
}): PlHistorySummary {
  const { snapshots, realised, liveTotal, today } = input;
  const todaySnap = snapshots.find((s) => s.businessDate === today) ?? null;

  let mismatch = false;
  if (todaySnap) {
    // The live figure is null exactly when the stored one is written as 0.
    mismatch = cents(todaySnap.unrealisedPl) !== cents(liveTotal ?? 0);
  }

  const sum = (pick: (r: PlRealised) => number) =>
    realised.reduce((s, r) => s + cents(pick(r)), 0) / 100;

  const dates = [
    ...snapshots.map((s) => s.businessDate),
    ...realised.map((r) => r.businessDate),
  ].sort();

  return {
    currentUnrealised: liveTotal,
    today: todaySnap,
    mismatch,
    totalLockedIn: sum((r) => r.lockedInPl),
    totalRealised: sum((r) => r.realisedPl),
    totalCarried: sum((r) => r.carriedPl),
    paymentCount: realised.length,
    trackingSince: dates[0] ?? null,
  };
}
