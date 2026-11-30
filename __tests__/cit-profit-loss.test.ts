/**
 * Tests for components/cash-in-transit/profitLoss.ts
 * HQ Collections P/L = (amount_usd ÷ receive_rate) × (hq_sale_rate − receive_rate),
 * rounded once to the cent, half away from zero.
 */
import { describe, test, expect } from "vitest";
import { computeCollectionProfitLoss } from "@/components/cash-in-transit/profitLoss";
import { rateProfitLossCents } from "@/components/agents/profitLoss";

describe("computeCollectionProfitLoss", () => {
  test("$10,000 at receive 1.2500, HQ sale 1.2900 is +320.00", () => {
    // 10,000 ÷ 1.25 = £8,000; £8,000 × 0.04 = $320
    expect(computeCollectionProfitLoss(10000, 1.29, 1.25)).toBe(320);
  });

  test("is not the old (hq − receive) × amount figure", () => {
    expect(computeCollectionProfitLoss(10000, 1.29, 1.25)).not.toBe(400);
  });

  test("HQ sale rate below the receive rate is a loss", () => {
    expect(computeCollectionProfitLoss(10000, 1.21, 1.25)).toBe(-320);
  });

  test("equal rates give zero", () => {
    expect(computeCollectionProfitLoss(10000, 1.25, 1.25)).toBe(0);
  });

  test("non-terminating pounds are rounded only once, at the end", () => {
    // 1,000 × 0.05 ÷ 1.3 = 38.4615…
    expect(computeCollectionProfitLoss(1000, 1.35, 1.3)).toBe(38.46);
    // 1,000 × −0.05 ÷ 1.3 = −38.4615…
    expect(computeCollectionProfitLoss(1000, 1.25, 1.3)).toBe(-38.46);
  });

  test("missing, zero or negative receive rate gives no figure", () => {
    expect(computeCollectionProfitLoss(10000, 1.29, null)).toBeNull();
    expect(computeCollectionProfitLoss(10000, 1.29, undefined)).toBeNull();
    expect(computeCollectionProfitLoss(10000, 1.29, 0)).toBeNull();
    expect(computeCollectionProfitLoss(10000, 1.29, 0.0000001)).toBeNull();
    expect(computeCollectionProfitLoss(10000, 1.29, -1.25)).toBeNull();
    expect(computeCollectionProfitLoss(10000, 1.29, NaN)).toBeNull();
  });

  test("an exact half cent rounds away from zero", () => {
    // 12.50 × 0.0025 ÷ 1.25 = 0.025 exactly
    expect(computeCollectionProfitLoss(12.5, 1.2525, 1.25)).toBe(0.03);
    expect(computeCollectionProfitLoss(12.5, 1.2475, 1.25)).toBe(-0.03);
    // 0.01 × 0.625 ÷ 1.25 = 0.005 exactly
    expect(computeCollectionProfitLoss(0.01, 1.875, 1.25)).toBe(0.01);
    expect(computeCollectionProfitLoss(0.01, 0.625, 1.25)).toBe(-0.01);
  });

  test("just under a half cent rounds toward zero", () => {
    // 12.50 × 0.002499 ÷ 1.25 = 0.02499
    expect(computeCollectionProfitLoss(12.5, 1.252499, 1.25)).toBe(0.02);
  });

  test("uses the same exact maths as the agent Rate P/L", () => {
    const cases: [number, number, number][] = [
      [10000, 1.29, 1.25],
      [987654.32, 1.271234, 1.263457],
      [0.01, 1.875, 1.25],
      [55555.55, 1.199999, 1.300001],
    ];
    for (const [amount, hq, rec] of cases) {
      expect(computeCollectionProfitLoss(amount, hq, rec)).toBe(
        rateProfitLossCents(hq, rec, amount) / 100
      );
    }
  });
});
