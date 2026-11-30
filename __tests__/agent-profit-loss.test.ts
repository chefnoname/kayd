/**
 * Tests for components/agents/profitLoss.ts
 * The Rate P/L headline on the Agents page and the dated breakdown in the
 * agent detail view must always agree.
 */
import { describe, test, expect } from "vitest";
import {
  buildRateProfitLossBreakdown,
  computeRateProfitLoss,
  latestDepositRateByAgent,
  poundsAtRate,
  type DepositAnchor,
  type RatePoint,
} from "@/components/agents/profitLoss";

function cents(n: number): number {
  return Math.round(n * 100);
}

function sumCents(amounts: number[]): number {
  return amounts.reduce((s, a) => s + cents(a), 0);
}

const deposit: DepositAnchor = {
  rate: 1.25,
  date: "2026-11-01",
  createdAt: "2026-11-01T10:00:00Z",
  amountReceivedGbp: 4000,
  amountUsdEquivalent: 5000,
};

function point(rate: number, createdAt: string): RatePoint {
  return { rate, createdAt, date: createdAt.slice(0, 10) };
}

describe("computeRateProfitLoss", () => {
  test("pounds (balance ÷ deposit rate) × (today − deposit rate)", () => {
    // Owes $10,000 taken at 1.2500 = £8,000; today 1.2900: £8,000 × 0.04
    expect(computeRateProfitLoss(10000, 1.25, 1.29)).toBe(320);
    // The next day at 1.2909: £8,000 × 0.0409
    expect(computeRateProfitLoss(10000, 1.25, 1.2909)).toBe(327.2);
    expect(computeRateProfitLoss(10050, 1.25, 1.29)).toBe(321.6);
  });

  test("negative when today's rate is below the deposit rate", () => {
    // 1000 ÷ 1.3 × −0.03 = −23.0769…
    expect(computeRateProfitLoss(1000, 1.3, 1.27)).toBe(-23.08);
  });

  test("null without today's rate, without a deposit, or with nothing owed", () => {
    expect(computeRateProfitLoss(1000, 1.25, null)).toBeNull();
    expect(computeRateProfitLoss(1000, null, 1.3)).toBeNull();
    expect(computeRateProfitLoss(0, 1.25, 1.3)).toBeNull();
    expect(computeRateProfitLoss(-50, 1.25, 1.3)).toBeNull();
  });

  test("null when the deposit rate is zero or below (nothing to divide by)", () => {
    expect(computeRateProfitLoss(1000, 0, 1.3)).toBeNull();
    expect(computeRateProfitLoss(1000, -1.25, 1.3)).toBeNull();
    // Rounds to 0 at numeric(12, 6), as the database sees it
    expect(computeRateProfitLoss(1000, 0.0000001, 1.3)).toBeNull();
    expect(computeRateProfitLoss(1000, Number.NaN, 1.3)).toBeNull();
  });
});

describe("poundsAtRate", () => {
  test("balance ÷ rate, null without a usable rate", () => {
    expect(poundsAtRate(10000, 1.25)).toBe(8000);
    expect(poundsAtRate(10000, null)).toBeNull();
    expect(poundsAtRate(10000, 0)).toBeNull();
  });
});

describe("latestDepositRateByAgent", () => {
  test("picks each agent's most recent deposit by created_at", () => {
    const map = latestDepositRateByAgent([
      { agent_id: "a", rate_used: "1.20", created_at: "2026-10-01T09:00:00Z" },
      { agent_id: "a", rate_used: "1.27", created_at: "2026-11-02T09:00:00Z" },
      { agent_id: "b", rate_used: 1.3, created_at: "2026-11-01T09:00:00Z" },
    ]);
    expect(map).toEqual({ a: 1.27, b: 1.3 });
  });

  test("on a created_at tie the first row wins", () => {
    const map = latestDepositRateByAgent([
      { agent_id: "a", rate_used: 1.1, created_at: "2026-11-02T09:00:00Z" },
      { agent_id: "a", rate_used: 1.2, created_at: "2026-11-02T09:00:00Z" },
    ]);
    expect(map.a).toBe(1.1);
  });
});

describe("buildRateProfitLossBreakdown", () => {
  test("one entry per rate change since the deposit, newest first, summing to the total", () => {
    const today = point(1.29, "2026-11-30T08:00:00Z");
    const result = buildRateProfitLossBreakdown({
      balanceUsd: 10050,
      lastDeposit: deposit,
      todayRate: today,
      rateEntries: [
        point(1.27, "2026-11-10T08:00:00Z"),
        point(1.24, "2026-11-05T08:00:00Z"),
        point(1.27, "2026-11-12T08:00:00Z"), // unchanged, skipped
        point(9.99, "2026-10-01T08:00:00Z"), // before the deposit, ignored
        today,
      ],
    });

    expect(result.status).toBe("ok");
    expect(result.total).toBe(321.6);
    expect(result.total).toBe(computeRateProfitLoss(10050, 1.25, 1.29));
    // $10,050 at 1.25 stands for £8,040
    expect(result.poundsAtBasis).toBe(8040);
    expect(result.entries.map((e) => [e.date, e.fromRate, e.toRate])).toEqual([
      ["2026-11-30", 1.27, 1.29],
      ["2026-11-10", 1.24, 1.27],
      ["2026-11-05", 1.25, 1.24],
    ]);
    // £8,040 × each rate change: +0.02, +0.03, −0.01
    expect(result.entries.map((e) => e.amount)).toEqual([160.8, 241.2, -80.4]);
    expect(sumCents(result.entries.map((e) => e.amount))).toBe(cents(321.6));
  });

  test("the owner's example: +320 on day 1, +327.20 on day 2 (+7.20)", () => {
    const day1 = point(1.29, "2026-11-28T08:00:00Z");
    const day2 = point(1.2909, "2026-11-29T08:00:00Z");
    const result = buildRateProfitLossBreakdown({
      balanceUsd: 10000,
      lastDeposit: deposit,
      todayRate: day2,
      rateEntries: [day1, day2],
    });
    expect(result.poundsAtBasis).toBe(8000);
    expect(result.total).toBe(327.2);
    expect(result.entries.map((e) => e.amount)).toEqual([7.2, 320]);
  });

  test("entries always add up to the headline to the cent, despite rounding", () => {
    const rates = [1.2713, 1.2687, 1.2741, 1.2699, 1.2733, 1.2701, 1.2758];
    const entries = rates.map((r, i) =>
      point(r, `2026-11-${String(i + 2).padStart(2, "0")}T08:00:00Z`)
    );
    const today = entries[entries.length - 1];
    const balance = 7777.77;
    const result = buildRateProfitLossBreakdown({
      balanceUsd: balance,
      lastDeposit: { ...deposit, rate: 1.2649 },
      todayRate: today,
      rateEntries: entries,
    });
    const headline = computeRateProfitLoss(balance, 1.2649, today.rate);
    expect(result.total).toBe(headline);
    expect(result.entries).toHaveLength(rates.length);
    expect(sumCents(result.entries.map((e) => e.amount))).toBe(cents(headline!));
  });

  test("today's rate is included even if it is missing from the entries list", () => {
    const today = point(1.3, "2026-11-30T08:00:00Z");
    const result = buildRateProfitLossBreakdown({
      balanceUsd: 1000,
      lastDeposit: deposit,
      todayRate: today,
      rateEntries: [],
    });
    // £800 × 0.05
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].amount).toBe(40);
    expect(result.total).toBe(40);
  });

  test("entries after today's rate are ignored", () => {
    const today = point(1.3, "2026-11-30T08:00:00Z");
    const result = buildRateProfitLossBreakdown({
      balanceUsd: 1000,
      lastDeposit: deposit,
      todayRate: today,
      rateEntries: [today, point(1.5, "2026-11-30T09:00:00Z")],
    });
    expect(result.total).toBe(40);
    expect(sumCents(result.entries.map((e) => e.amount))).toBe(4000);
  });

  test("no entries when the rate has not changed since the deposit", () => {
    const result = buildRateProfitLossBreakdown({
      balanceUsd: 1000,
      lastDeposit: deposit,
      todayRate: point(1.25, "2026-11-30T08:00:00Z"),
      rateEntries: [point(1.25, "2026-11-15T08:00:00Z")],
    });
    expect(result.status).toBe("ok");
    expect(result.total).toBe(0);
    expect(result.entries).toEqual([]);
  });

  test("empty states mirror when the headline is not shown", () => {
    const today = point(1.3, "2026-11-30T08:00:00Z");
    expect(
      buildRateProfitLossBreakdown({ balanceUsd: 1000, lastDeposit: null, todayRate: today, rateEntries: [] })
    ).toEqual({ status: "no_deposit", total: null, poundsAtBasis: null, entries: [] });
    expect(
      buildRateProfitLossBreakdown({ balanceUsd: 1000, lastDeposit: deposit, todayRate: null, rateEntries: [] })
    ).toEqual({ status: "no_rate_today", total: null, poundsAtBasis: null, entries: [] });
    expect(
      buildRateProfitLossBreakdown({ balanceUsd: 0, lastDeposit: deposit, todayRate: today, rateEntries: [] })
    ).toEqual({ status: "no_balance", total: null, poundsAtBasis: null, entries: [] });
    // A deposit rate of zero cannot be divided by: treated like no deposit
    expect(
      buildRateProfitLossBreakdown({
        balanceUsd: 1000,
        lastDeposit: { ...deposit, rate: 0 },
        todayRate: today,
        rateEntries: [],
      })
    ).toEqual({ status: "no_deposit", total: null, poundsAtBasis: null, entries: [] });
  });

  test("random paths: the entries always sum to the headline to the cent", () => {
    // Deterministic pseudo-random numbers (mulberry32)
    let seed = 12345;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const rate = () => Math.round((1.1 + rand() * 0.4) * 1e6) / 1e6;
    for (let run = 0; run < 500; run++) {
      const balance = Math.round(rand() * 10 ** (2 + Math.floor(rand() * 6)) * 100) / 100 + 0.01;
      const basis = rate();
      const path = Array.from({ length: 1 + Math.floor(rand() * 10) }, (_, i) =>
        point(rate(), `2026-11-${String(i + 2).padStart(2, "0")}T08:00:00Z`)
      );
      const today = path[path.length - 1];
      const result = buildRateProfitLossBreakdown({
        balanceUsd: balance,
        lastDeposit: { ...deposit, rate: basis },
        todayRate: today,
        rateEntries: path,
      });
      const headline = computeRateProfitLoss(balance, basis, today.rate);
      expect(result.total).toBe(headline);
      expect(sumCents(result.entries.map((e) => e.amount))).toBe(cents(headline!));
    }
  });
});
