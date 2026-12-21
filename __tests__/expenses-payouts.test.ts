import { describe, expect, test } from "vitest";
import { monthTotals, sumMoney } from "@/components/expenses/totals";
import type { Expense } from "@/components/expenses/types";
import { payoutOtherSide, searchPayouts } from "@/components/payouts/payoutMath";
import type { Payout } from "@/components/payouts/types";
import { computeRateProfitLoss, latestDepositRateByAgent } from "@/components/agents/profitLoss";
import { describeEvent } from "@/lib/console/activity";
import { fetchAll } from "@/lib/fetch-all";
import { monthLabel, monthRange, shiftMonth } from "@/lib/month";

const expense = (over: Partial<Expense>): Expense => ({
  id: "1",
  direction: "out",
  category: "Rent",
  description: null,
  amount_gbp: 100,
  date: "2026-12-01",
  created_at: "2026-12-01T09:00:00Z",
  ...over,
});

describe("months", () => {
  test("cross year ends", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", before: "2027-01-01" });
    expect(monthLabel("2026-12")).toBe("December 2026");
  });
});

describe("monthTotals", () => {
  test("groups by category and adds deposits and payouts from their own pages", () => {
    const t = monthTotals(
      [
        expense({ category: "Salaries", amount_gbp: 2000 }),
        expense({ category: "Rent", amount_gbp: 0.1 }),
        expense({ category: "rent", amount_gbp: 0.2 }),
        expense({ direction: "in", category: "Commission", amount_gbp: 50 }),
      ],
      1000,
      300
    );
    expect(t.in.lines.map((l) => [l.name, l.amount])).toEqual([
      ["Agent deposits", 1000],
      ["Commission", 50],
    ]);
    expect(t.out.lines.map((l) => [l.name, l.amount])).toEqual([
      ["Customer payouts", 300],
      ["Salaries", 2000],
      ["Rent", 0.3],
    ]);
    expect(t.in.total).toBe(1050);
    expect(t.out.total).toBe(2300.3);
    expect(t.net).toBe(-1250.3);
  });

  test("an empty month is zero with no lines", () => {
    expect(monthTotals([], 0, 0)).toEqual({
      in: { lines: [], total: 0 },
      out: { lines: [], total: 0 },
      net: 0,
    });
  });

  test("sumMoney does not drift", () => {
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
  });
});

describe("payouts", () => {
  test("converts either way at the payout's own rate", () => {
    expect(payoutOtherSide(100, "GBP", 1.25)).toEqual({ amount: 125, currency: "USD" });
    expect(payoutOtherSide(125, "USD", 1.25)).toEqual({ amount: 100, currency: "GBP" });
    expect(payoutOtherSide(100, "GBP", 0)).toBeNull();
    expect(payoutOtherSide(Number("abc"), "GBP", 1.25)).toBeNull();
  });

  test("search matches reference, name and location", () => {
    const p = { reference: "KD-101", customer_name: "Amina Said", location: "Leicester" } as Payout;
    expect(searchPayouts([p], "kd-1")).toHaveLength(1);
    expect(searchPayouts([p], "amina")).toHaveLength(1);
    expect(searchPayouts([p], "leic")).toHaveLength(1);
    expect(searchPayouts([p], "london")).toHaveLength(0);
  });
});

describe("agent deposits at the send rate", () => {
  test("Rate P/L compares receive rate with receive rate", () => {
    const basis = latestDepositRateByAgent([
      { agent_id: "a", rate_used: "1.20", pl_basis_rate: "1.25", created_at: "2026-12-22T09:00:00Z" },
      { agent_id: "b", rate_used: "1.24", pl_basis_rate: null, created_at: "2026-12-01T09:00:00Z" },
    ]);
    expect(basis).toEqual({ a: 1.25, b: 1.24 });
    // Same receive rate as on the day of the deposit: no profit or loss.
    expect(computeRateProfitLoss(10000, basis.a, 1.25)).toBe(0);
  });
});

describe("fetchAll", () => {
  test("keeps reading past 1,000 rows", async () => {
    const rows = Array.from({ length: 2300 }, (_, i) => i);
    const res = await fetchAll<number>(async (a, b) => ({ data: rows.slice(a, b + 1), error: null }));
    expect(res.data).toHaveLength(2300);
  });

  test("returns no partial rows on an error", async () => {
    const res = await fetchAll<number>(async (a) =>
      a === 0
        ? { data: Array(1000).fill(1), error: null }
        : { data: null, error: { message: "boom" } }
    );
    expect(res).toEqual({ data: [], error: "boom" });
  });
});

describe("activity log text", () => {
  const row = (entity_type: string, new_data: Record<string, unknown>) =>
    ({ entity_type, action: "insert", old_data: null, new_data }) as any;

  test("payouts and expenses", () => {
    const p = describeEvent(row("payouts", { customer_name: "Amina", amount_gbp: 100 }), true);
    expect([p.label, p.detail, p.amount]).toEqual([
      "Payout",
      "Customer payout recorded to Amina",
      "£100.00",
    ]);
    const e = describeEvent(
      row("expenses", { direction: "out", category: "Salaries", description: "Yusuf", amount_gbp: 9 }),
      false
    );
    expect([e.label, e.detail, e.amount]).toEqual([
      "Money out",
      "Expenses entry recorded for Salaries",
      null,
    ]);
  });
});
