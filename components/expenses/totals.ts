import type { Expense, ExpenseDirection } from "./types";

/** A line of the month's money in or money out. */
export interface MonthLine {
  name: string;
  /** Set on lines Kayd adds up from another page. */
  source?: string;
  amount: number;
}

export interface MonthTotals {
  in: { lines: MonthLine[]; total: number };
  out: { lines: MonthLine[]; total: number };
  net: number;
}

const toPence = (n: number) => Math.round(n * 100);

export function sumMoney(amounts: number[]): number {
  return amounts.reduce((s, a) => s + toPence(a), 0) / 100;
}

function side(
  expenses: Expense[],
  direction: ExpenseDirection,
  recorded: MonthLine
): { lines: MonthLine[]; total: number } {
  const byCategory = new Map<string, { name: string; pence: number }>();
  for (const e of expenses) {
    if (e.direction !== direction) continue;
    const key = e.category.toLowerCase();
    const line = byCategory.get(key) ?? { name: e.category, pence: 0 };
    line.pence += toPence(e.amount_gbp);
    byCategory.set(key, line);
  }
  const lines: MonthLine[] = [...byCategory.values()]
    .sort((a, b) => b.pence - a.pence || a.name.localeCompare(b.name))
    .map((l) => ({ name: l.name, amount: l.pence / 100 }));
  if (recorded.amount !== 0) lines.unshift(recorded);
  return { lines, total: sumMoney(lines.map((l) => l.amount)) };
}

/**
 * The month's money in and out, in pounds: entries from the Expenses page plus
 * agent deposits received and customer payouts, which staff already record on
 * their own pages and should not have to type in twice.
 */
export function monthTotals(
  expenses: Expense[],
  agentDepositsGbp: number,
  payoutsGbp: number
): MonthTotals {
  const moneyIn = side(expenses, "in", {
    name: "Agent deposits",
    source: "From the Agent Deposits page",
    amount: agentDepositsGbp,
  });
  const moneyOut = side(expenses, "out", {
    name: "Customer payouts",
    source: "From the Payouts page",
    amount: payoutsGbp,
  });
  return { in: moneyIn, out: moneyOut, net: sumMoney([moneyIn.total, -moneyOut.total]) };
}
