/**
 * Tests for components/agents/profitLoss.ts
 * The Rate P/L headline on the Agents page (also stored daily by
 * public.agent_rate_pl()).
 */
import { describe, test, expect } from "vitest";
import {
  computeRateProfitLoss,
  latestDepositRateByAgent,
  poundsAtRate,
} from "@/components/agents/profitLoss";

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
