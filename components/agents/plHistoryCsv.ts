/**
 * The "Download history" CSV in the agent detail view: the agent's daily Rate
 * P/L from the agent's last deposit (the day the agent last paid) up to today,
 * never more than CSV_MAX_MONTHS back.
 *
 * Each row comes from the stored history (agent_pl_snapshots and
 * agent_pl_realised, migration 021) where it exists. Stored history only began
 * on STORED_HISTORY_START, so for earlier dates in the window the daily
 * position is calculated with the same formula and helpers as the Agents page
 * (profitLoss.ts):
 *
 *   P/L = pounds × (that day's receive rate − rate on the last deposit)
 *   pounds = outstanding ÷ rate on the last deposit
 *
 * using that business date's latest receive rate and, as the outstanding,
 * the agent's balance today: the window starts at the last deposit, and the
 * balance is taken to change only when the agent pays. Those rows say
 * "calculated" in the Source column and the assumption in Notes.
 *
 * Pure functions only: no Supabase, no React.
 */

import { computeRateProfitLoss, isUsableBasisRate, poundsAtRate } from "./profitLoss";
import type { PlRealised, PlSnapshot } from "./profitLossHistory";

/** The first business date with stored history (migration 021 went live). */
export const STORED_HISTORY_START = "2026-11-30";

/** How far back the download can go from today. */
export const CSV_MAX_MONTHS = 6;

export interface CsvRateEntry {
  /** Business date the rate was entered for (YYYY-MM-DD). */
  date: string;
  /** ISO timestamp it was entered; the latest one on a date counts. */
  createdAt: string;
  receiveRate: number;
}

export interface CsvLastDeposit {
  /** Business date of the agent's most recent deposit (YYYY-MM-DD). */
  date: string;
  /** The receive rate that deposit counts at (depositBasisRate()). */
  rate: number;
}

export type PlCsvSource = "stored" | "calculated";

export interface PlCsvRow {
  date: string;
  event: "Daily position" | "Agent paid";
  /** That day's receive rate, or the payment rate for "Agent paid". */
  receiveRate: number;
  /** Rate on the last deposit (for a payment: the deposit before it). */
  basisRate: number | null;
  /** Outstanding USD (for a payment: just before it). */
  outstandingUsd: number;
  pounds: number | null;
  /** Daily P/L, or the P/L locked in by the payment. */
  plUsd: number;
  /** Move since the previous daily row, counting payments in between. */
  changeUsd: number | null;
  source: PlCsvSource;
  notes: string;
}

export interface PlCsvWindow {
  from: string;
  to: string;
}

const CALCULATED_NOTE =
  "Calculated: that day's latest receive rate; outstanding taken as today's balance " +
  "(it only changes when the agent pays)";

const cents = (n: number): number => Math.round(n * 100);

/** YYYY-MM-DD minus whole calendar months, clamped to the month's last day. */
export function monthsBefore(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const total = y * 12 + (m - 1) - months;
  const year = Math.floor(total / 12);
  const month = total - year * 12; // 0-based
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * From the last deposit's date (or CSV_MAX_MONTHS before today, whichever is
 * later) to today. Null without a deposit.
 */
export function plCsvWindow(today: string, lastDepositDate: string | null): PlCsvWindow | null {
  if (!lastDepositDate) return null;
  const cap = monthsBefore(today, CSV_MAX_MONTHS);
  const from = lastDepositDate > cap ? lastDepositDate : cap;
  if (from > today) return null;
  return { from, to: today };
}

type Dated =
  | { kind: "payment"; date: string; at: number; r: PlRealised }
  | { kind: "stored"; date: string; s: PlSnapshot }
  | { kind: "calculated"; date: string; rate: number; pl: number };

/**
 * Rows for the CSV, oldest first. On one date, payments (oldest first) come
 * before the daily position, which is the position at the end of that day.
 * Empty when there is no deposit or nothing in the window.
 */
export function buildPlCsvRows(input: {
  today: string;
  lastDeposit: CsvLastDeposit | null;
  /** The agent's outstanding balance now (agents.balance_usd). */
  balanceUsd: number;
  snapshots: PlSnapshot[];
  realised: PlRealised[];
  rateEntries: CsvRateEntry[];
  /** Defaults to STORED_HISTORY_START. */
  storedSince?: string;
}): PlCsvRow[] {
  const { today, lastDeposit, balanceUsd, snapshots, realised, rateEntries } = input;
  const storedSince = input.storedSince ?? STORED_HISTORY_START;
  const window = plCsvWindow(today, lastDeposit?.date ?? null);
  if (!window || !lastDeposit) return [];
  const inWindow = (d: string) => d >= window.from && d <= window.to;

  const items: Dated[] = [];

  const storedDates = new Set<string>();
  for (const s of snapshots) {
    if (!inWindow(s.businessDate) || storedDates.has(s.businessDate)) continue;
    storedDates.add(s.businessDate);
    items.push({ kind: "stored", date: s.businessDate, s });
  }

  // Before stored history began: each date's latest receive rate.
  const latest = new Map<string, CsvRateEntry>();
  for (const e of rateEntries) {
    if (!inWindow(e.date) || e.date >= storedSince || storedDates.has(e.date)) continue;
    const cur = latest.get(e.date);
    if (!cur || new Date(e.createdAt).getTime() > new Date(cur.createdAt).getTime()) {
      latest.set(e.date, e);
    }
  }
  if (isUsableBasisRate(lastDeposit.rate)) {
    for (const e of Array.from(latest.values())) {
      const pl = computeRateProfitLoss(balanceUsd, lastDeposit.rate, e.receiveRate);
      if (pl == null) continue; // nothing owed: no position, as nothing is stored then
      items.push({ kind: "calculated", date: e.date, rate: e.receiveRate, pl });
    }
  }

  for (const r of realised) {
    if (!inWindow(r.businessDate)) continue;
    items.push({ kind: "payment", date: r.businessDate, at: new Date(r.paidAt).getTime(), r });
  }

  items.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const ap = a.kind === "payment" ? 0 : 1;
    const bp = b.kind === "payment" ? 0 : 1;
    if (ap !== bp) return ap - bp;
    if (a.kind === "payment" && b.kind === "payment") return a.at - b.at;
    return 0;
  });

  const rows: PlCsvRow[] = [];
  let prevDayCents: number | null = null;
  let lockedCents = 0;

  for (const item of items) {
    if (item.kind === "payment") {
      const r = item.r;
      lockedCents += cents(r.lockedInPl);
      const notes =
        `Paid £${r.amountReceivedGbp.toFixed(2)} = $${r.amountPaidUsd.toFixed(2)}; ` +
        `outstanding after $${r.balanceAfterUsd.toFixed(2)}. ` +
        (r.basisRate == null
          ? "First deposit: no earlier rate to measure from."
          : `Locked in: ${signed(r.realisedPl)} on the amount paid, ` +
            `${signed(r.carriedPl)} on the balance still owed.`);
      rows.push({
        date: r.businessDate,
        event: "Agent paid",
        receiveRate: r.paymentRate,
        basisRate: r.basisRate,
        outstandingUsd: r.balanceBeforeUsd,
        pounds: poundsAtRate(r.balanceBeforeUsd, r.basisRate),
        plUsd: r.lockedInPl,
        changeUsd: null,
        source: "stored",
        notes,
      });
      continue;
    }

    const plCents = cents(item.kind === "stored" ? item.s.unrealisedPl : item.pl);
    const derived = prevDayCents == null ? null : (plCents - prevDayCents + lockedCents) / 100;

    if (item.kind === "stored") {
      const s = item.s;
      const useDerived = s.changePl == null && derived != null;
      rows.push({
        date: s.businessDate,
        event: "Daily position",
        receiveRate: s.receiveRate,
        basisRate: s.basisRate,
        outstandingUsd: s.balanceUsd,
        pounds: poundsAtRate(s.balanceUsd, s.basisRate),
        plUsd: s.unrealisedPl,
        changeUsd: s.changePl ?? derived,
        source: "stored",
        notes: useDerived ? "Change worked out from the previous row" : "",
      });
    } else {
      rows.push({
        date: item.date,
        event: "Daily position",
        receiveRate: item.rate,
        basisRate: lastDeposit.rate,
        outstandingUsd: balanceUsd,
        pounds: poundsAtRate(balanceUsd, lastDeposit.rate),
        plUsd: item.pl,
        changeUsd: derived,
        source: "calculated",
        notes: CALCULATED_NOTE,
      });
    }
    prevDayCents = plCents;
    lockedCents = 0;
  }

  return rows;
}

function signed(n: number): string {
  const v = money(n);
  return v.startsWith("-") || v === "0.00" ? v : `+${v}`;
}

/** 2 decimal places, no thousands separators, never "-0.00". */
function money(n: number): string {
  const s = (cents(n) / 100).toFixed(2);
  return s === "-0.00" ? "0.00" : s;
}

/** Rates at 4 to 6 decimal places (numeric(12, 6) in the database). */
function rate(n: number): string {
  return n.toFixed(6).replace(/(\.\d{4}\d*?)0+$/, "$1");
}

/** Quote a value for a CSV cell; text that a spreadsheet would run as a formula is neutralised. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  const isNumber = /^-?\d+(\.\d+)?$/.test(s);
  const safe = !isNumber && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const PL_CSV_HEADER = [
  "Date",
  "Event",
  "Receive rate",
  "Rate on last deposit",
  "Outstanding (USD)",
  "Pounds (GBP)",
  "P/L (USD)",
  "Change vs previous day (USD)",
  "Source",
  "Notes",
];

/** The CSV text (CRLF line endings), header first. */
export function plCsvToString(rows: PlCsvRow[]): string {
  const lines = rows.map((r) => [
    r.date,
    r.event,
    rate(r.receiveRate),
    r.basisRate == null ? "" : rate(r.basisRate),
    money(r.outstandingUsd),
    r.pounds == null ? "" : money(r.pounds),
    money(r.plUsd),
    r.changeUsd == null ? "" : money(r.changeUsd),
    r.source,
    r.notes,
  ]);
  return [PL_CSV_HEADER, ...lines].map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** e.g. "rate-pl-amina-yusuf-2026-11-01-to-2026-11-30.csv". */
export function plCsvFilename(agentName: string, window: PlCsvWindow): string {
  const slug =
    agentName
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "agent";
  return `rate-pl-${slug}-${window.from}-to-${window.to}.csv`;
}
