import type { Deposit, DepositMovement } from "./types";

/** Money maths in whole cents so running balances never drift. */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

export type DepositState = "held" | "partial" | "released";

/**
 * Display state for a deposit. "partial" means it is still held but less than
 * was originally deposited remains.
 */
export function depositState(
  d: Pick<Deposit, "status" | "amount_usd" | "balance_usd">
): DepositState {
  if (d.status === "released") return "released";
  return toCents(d.balance_usd) < toCents(d.amount_usd) ? "partial" : "held";
}

export type HistoryEntryKind = "deposit" | "release" | "adjustment";

export interface HistoryEntry {
  id: string;
  kind: HistoryEntryKind;
  /** ISO date or timestamp. */
  date: string;
  /** Signed change to the balance: + money in, − money out. */
  change: number;
  /** Balance after this entry. */
  balance: number;
  by: string | null;
  releasedTo: string | null;
  note: string | null;
  backfilled: boolean;
}

export interface DepositHistory {
  entries: HistoryEntry[];
  /** Balance after the last entry. */
  closingBalance: number;
  /** False if the stored balance disagrees with the trail (should never happen). */
  matchesStoredBalance: boolean;
}

function signedChange(m: DepositMovement): number {
  return m.kind === "release" ? -Math.abs(m.amount_usd) : m.amount_usd;
}

function compareMovements(a: DepositMovement, b: DepositMovement): number {
  const t = a.occurred_at.localeCompare(b.occurred_at);
  if (t !== 0) return t;
  return a.created_at.localeCompare(b.created_at);
}

/**
 * The deposit's full trail: the original deposit, then every movement in time
 * order, each with the running balance after it.
 */
export function buildDepositHistory(
  deposit: Pick<
    Deposit,
    "id" | "amount_usd" | "balance_usd" | "date_received" | "recorded_by"
  >,
  movements: DepositMovement[]
): DepositHistory {
  let running = toCents(deposit.amount_usd);
  const entries: HistoryEntry[] = [
    {
      id: `opening-${deposit.id}`,
      kind: "deposit",
      date: deposit.date_received,
      change: fromCents(running),
      balance: fromCents(running),
      by: deposit.recorded_by,
      releasedTo: null,
      note: null,
      backfilled: false,
    },
  ];

  for (const m of [...movements].sort(compareMovements)) {
    const change = toCents(signedChange(m));
    running += change;
    entries.push({
      id: m.id,
      kind: m.kind,
      date: m.occurred_at,
      change: fromCents(change),
      balance: fromCents(running),
      by: m.created_by_name,
      releasedTo: m.released_to,
      note: m.note,
      backfilled: m.backfilled,
    });
  }

  return {
    entries,
    closingBalance: fromCents(running),
    matchesStoredBalance: running === toCents(deposit.balance_usd),
  };
}

export type ReleaseAmountCheck =
  | { ok: true; amount: number }
  | { ok: false; error: string };

/**
 * Validate a release amount typed by staff against the remaining balance.
 * The database enforces the same rule; this gives a friendly message first.
 */
export function checkReleaseAmount(
  raw: string,
  remaining: number
): ReleaseAmountCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Enter an amount to release." };
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    return { ok: false, error: "Amount must be a number." };
  }
  const cents = toCents(value);
  if (Math.abs(value * 100 - cents) > 1e-6) {
    return { ok: false, error: "Amount can have at most 2 decimal places." };
  }
  if (cents <= 0) {
    return { ok: false, error: "Amount must be greater than 0." };
  }
  if (cents > toCents(remaining)) {
    return { ok: false, error: "Amount is more than the remaining balance." };
  }
  return { ok: true, amount: fromCents(cents) };
}

/** Sum of what is still held across deposits. */
export function totalHeld(
  deposits: Pick<Deposit, "status" | "balance_usd">[]
): number {
  return fromCents(
    deposits
      .filter((d) => d.status === "held")
      .reduce((s, d) => s + toCents(d.balance_usd), 0)
  );
}
