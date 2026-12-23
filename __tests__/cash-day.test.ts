import { describe, expect, test } from "vitest";
import { agentPosition, buildCashDay, expectedClosing, formatAgentBalance } from "@/lib/cash-day";

const m = (date: string, gbp: number, usd = 0) => ({ date, gbp, usd });
const TODAY = "2026-12-22";

describe("End of Day cash", () => {
  test("never closed: earlier cash opens the day, and payouts go out", () => {
    // CLICKPAY's figures on 22 December 2026.
    const collections = [
      m("2026-12-15", 9000),
      m("2026-12-16", 34240),
      m("2026-12-20", 1300),
      m(TODAY, 1900, 2360.75),
    ];
    const day = buildCashDay(TODAY, null, collections, [m(TODAY, 1400, 1795.5)], []);
    expect(day.openingGBP).toBe(44540);
    expect(day.collections).toEqual({ gbp: 1900, usd: 2360.75 });
    expect(day.payouts).toEqual({ gbp: 1400, usd: 1795.5 });
    expect(expectedClosing(day)).toEqual({
      expectedGBP: 45040,
      formula: "£44,540.00 + £1,900.00 − £1,400.00 − £0.00 = £45,040.00",
    });
  });

  test("the counted closing is carried once, and unclosed days are not lost", () => {
    const day = buildCashDay(
      TODAY,
      { date: "2026-12-19", closingGBP: 500 },
      [m("2026-12-20", 100), m(TODAY, 50)],
      [m("2026-12-21", 30.1)],
      []
    );
    expect(day.openingGBP).toBe(569.9);
    expect(expectedClosing(day).expectedGBP).toBe(619.9);
  });

  test("sold pounds leave the office, today and before", () => {
    const day = buildCashDay(
      TODAY,
      null,
      [m("2026-12-20", 1000)],
      [],
      [m("2026-12-21", 400, 512), m(TODAY, 250.5, 320.64)]
    );
    expect(day.openingGBP).toBe(600);
    expect(day.sales).toEqual({ gbp: 250.5, usd: 320.64 });
    expect(expectedClosing(day).expectedGBP).toBe(349.5);
  });

  test("more paid out than held shows as a shortfall", () => {
    const day = buildCashDay(TODAY, null, [], [m(TODAY, 10)], []);
    expect(expectedClosing(day).expectedGBP).toBe(-10);
  });
});

describe("agent balances", () => {
  test("one agent's balance never shows a minus sign", () => {
    const f = (n: number) => `$${n.toFixed(2)}`;
    expect(formatAgentBalance(-250, f)).toBe("$250.00 credit");
    expect(formatAgentBalance(250, f)).toBe("$250.00");
    expect(formatAgentBalance(0, f)).toBe("$0.00");
  });

  test("a balance below zero is money received, shown without a minus", () => {
    expect(agentPosition(-59639.65)).toEqual({
      label: "Agents in credit",
      amount: 59639.65,
      inCredit: true,
    });
    expect(agentPosition(250)).toEqual({ label: "Agents owe", amount: 250, inCredit: false });
    expect(agentPosition(0).inCredit).toBe(false);
  });
});
