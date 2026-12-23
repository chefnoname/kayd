import type { createClient } from "@/lib/supabase";
import { fetchAll } from "@/lib/fetch-all";
import { formatCurrency } from "@/lib/utils";

type Client = ReturnType<typeof createClient>;

/** One movement of physical pounds, on the day it happened. */
export interface CashMovement {
  date: string;
  gbp: number;
  usd: number;
}

export interface LastClosedDay {
  date: string;
  closingGBP: number;
}

export interface CashDay {
  /** Pounds held at the start of the day. */
  openingGBP: number;
  /** The last day that was closed before this one, if any. */
  lastClosed: LastClosedDay | null;
  /** Pounds received from agents today, and the dollars they were credited. */
  collections: { gbp: number; usd: number };
  /** Pounds paid out to customers today, and the dollars that brings in. */
  payouts: { gbp: number; usd: number };
  /** Collected pounds sold today, and the dollars that brings in. */
  sales: { gbp: number; usd: number };
}

const toPence = (n: number) => Math.round(n * 100);

function total(rows: CashMovement[]): { gbp: number; usd: number } {
  return {
    gbp: rows.reduce((s, r) => s + toPence(r.gbp), 0) / 100,
    usd: rows.reduce((s, r) => s + toPence(r.usd), 0) / 100,
  };
}

/**
 * The day's pounds. The opening balance is the last counted closing plus
 * everything recorded since, so days nobody closed don't lose their cash.
 * The movements must cover every day after the last closed one, up to and
 * including `today`.
 */
export function buildCashDay(
  today: string,
  lastClosed: LastClosedDay | null,
  collections: CashMovement[],
  payouts: CashMovement[],
  sales: CashMovement[]
): CashDay {
  const before = (r: CashMovement) => r.date < today;
  const on = (r: CashMovement) => r.date === today;
  const openingPence =
    toPence(lastClosed?.closingGBP ?? 0) +
    toPence(total(collections.filter(before)).gbp) -
    toPence(total(payouts.filter(before)).gbp) -
    toPence(total(sales.filter(before)).gbp);
  return {
    openingGBP: openingPence / 100,
    lastClosed,
    collections: total(collections.filter(on)),
    payouts: total(payouts.filter(on)),
    sales: total(sales.filter(on)),
  };
}

/** What the safe should hold at the end of the day: opening + in − out. */
export function expectedClosing(day: CashDay): { expectedGBP: number; formula: string } {
  const expectedGBP =
    (toPence(day.openingGBP) +
      toPence(day.collections.gbp) -
      toPence(day.payouts.gbp) -
      toPence(day.sales.gbp)) /
    100;
  const f = (n: number) => formatCurrency(n, "GBP");
  return {
    expectedGBP,
    formula: `${f(day.openingGBP)} + ${f(day.collections.gbp)} − ${f(day.payouts.gbp)} − ${f(day.sales.gbp)} = ${f(expectedGBP)}`,
  };
}

/** Read the last closed day and everything recorded since, for one organisation. */
export async function loadCashDay(
  supabase: Client,
  orgId: string,
  today: string
): Promise<{ day: CashDay; error: null } | { day: null; error: string }> {
  const { data: closedRow, error: closedError } = await supabase
    .from("daily_balances")
    .select("date, closing_gbp")
    .eq("organisation_id", orgId)
    .eq("is_closed", true)
    .lt("date", today)
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (closedError) return { day: null, error: closedError.message };
  const lastClosed = closedRow
    ? { date: closedRow.date as string, closingGBP: Number(closedRow.closing_gbp) }
    : null;

  const since = (table: string, gbp: string, usd: string) =>
    fetchAll<Record<string, unknown>>((a, b) => {
      let q = supabase
        .from(table)
        .select(`date, ${gbp}, ${usd}`)
        .eq("organisation_id", orgId)
        .lte("date", today);
      if (lastClosed) q = q.gt("date", lastClosed.date);
      return q.order("id").range(a, b);
    }).then(({ data, error }) => ({
      error,
      rows: data.map((r) => ({
        date: String(r.date),
        gbp: Number(r[gbp]),
        usd: Number(r[usd]),
      })),
    }));

  const [collections, payouts, sales] = await Promise.all([
    since("agent_deposits", "amount_received_gbp", "amount_usd_equivalent"),
    since("payouts", "amount_gbp", "amount_usd"),
    since("sales", "amount_gbp", "amount_usd"),
  ]);
  const failed = collections.error ?? payouts.error ?? sales.error;
  if (failed) return { day: null, error: failed };
  return {
    day: buildCashDay(today, lastClosed, collections.rows, payouts.rows, sales.rows),
    error: null,
  };
}

/**
 * One agent's balance, never with a minus sign: an agent who has paid in more
 * than they owed reads as "$250.00 credit".
 */
export function formatAgentBalance(balance: number, format: (amount: number) => string): string {
  return balance < 0 ? `${format(-balance)} credit` : format(balance);
}

/**
 * How to describe the agents' combined balance. Balances go below zero when
 * agents have paid in more than they owed; that is money received, not a debt.
 */
export function agentPosition(balance: number): { label: string; amount: number; inCredit: boolean } {
  return balance < 0
    ? { label: "Agents in credit", amount: -balance, inCredit: true }
    : { label: "Agents owe", amount: balance, inCredit: false };
}
