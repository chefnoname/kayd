import { describe, test, expect } from "vitest";
import {
  formatDisplayMoney,
  formatSecondaryMoney,
  isUsableRate,
  otherCurrency,
  roundMoney,
  todaysRate,
  toDisplayAmount,
} from "../lib/display-currency";

const RATE = 1.29; // USD per GBP

describe("toDisplayAmount: native currency handling", () => {
  test("USD shown in pounds is divided by today's rate and flagged as an estimate", () => {
    expect(toDisplayAmount(1290, "USD", "GBP", RATE)).toEqual({
      amount: 1000,
      currency: "GBP",
      estimated: true,
    });
  });

  test("USD shown in dollars is unchanged and not an estimate", () => {
    expect(toDisplayAmount(1290, "USD", "USD", RATE)).toEqual({
      amount: 1290,
      currency: "USD",
      estimated: false,
    });
  });

  test("native GBP shown in pounds is its real value, never USD / rate", () => {
    expect(toDisplayAmount(500, "GBP", "GBP", RATE)).toEqual({
      amount: 500,
      currency: "GBP",
      estimated: false,
    });
  });

  test("native GBP shown in dollars is multiplied by the rate", () => {
    expect(toDisplayAmount(500, "GBP", "USD", RATE)).toEqual({
      amount: 645,
      currency: "USD",
      estimated: true,
    });
  });

  test("a stored equivalent in the display currency wins over converting", () => {
    // Deposit of £500 booked at 1.2500 → $625 stored; today's rate is 1.29.
    expect(toDisplayAmount(500, "GBP", "USD", RATE, { known: { USD: 625 } })).toEqual({
      amount: 625,
      currency: "USD",
      estimated: false,
    });
  });

  test("a stored equivalent is ignored when it is not the display currency", () => {
    expect(
      toDisplayAmount(500, "GBP", "GBP", RATE, { known: { USD: 625 } })
    ).toEqual({ amount: 500, currency: "GBP", estimated: false });
  });

  test("a non-finite stored equivalent falls back to converting", () => {
    expect(
      toDisplayAmount(500, "GBP", "USD", RATE, { known: { USD: Number.NaN } }).amount
    ).toBe(645);
    expect(
      toDisplayAmount(500, "GBP", "USD", RATE, { known: { USD: null } }).amount
    ).toBe(645);
  });

  test("never double-converts: GBP → USD → GBP round-trips at the same rate", () => {
    const usd = toDisplayAmount(123.45, "GBP", "USD", RATE).amount;
    expect(toDisplayAmount(usd, "USD", "GBP", RATE).amount).toBe(123.45);
  });
});

describe("toDisplayAmount: missing or bad rate", () => {
  for (const rate of [null, undefined, 0, -1.29, Number.NaN, Number.POSITIVE_INFINITY]) {
    test(`rate ${String(rate)} keeps the native currency`, () => {
      expect(toDisplayAmount(1290, "USD", "GBP", rate)).toEqual({
        amount: 1290,
        currency: "USD",
        estimated: false,
      });
      expect(toDisplayAmount(500, "GBP", "USD", rate)).toEqual({
        amount: 500,
        currency: "GBP",
        estimated: false,
      });
    });
  }

  test("a stored equivalent is still used without a rate", () => {
    expect(toDisplayAmount(500, "GBP", "USD", null, { known: { USD: 625 } })).toEqual({
      amount: 625,
      currency: "USD",
      estimated: false,
    });
  });

  test("non-finite amounts show as zero", () => {
    expect(toDisplayAmount(Number.NaN, "USD", "GBP", RATE).amount).toBe(0);
    expect(toDisplayAmount(Number.NaN, "USD", "USD", RATE).amount).toBe(0);
  });
});

describe("rounding", () => {
  test("rounds to pennies, half away from zero", () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(2.675)).toBe(2.68);
    expect(roundMoney(10)).toBe(10);
  });

  test("never returns negative zero", () => {
    expect(Object.is(roundMoney(-0.001), 0)).toBe(true);
    expect(Object.is(roundMoney(-0), 0)).toBe(true);
    expect(formatDisplayMoney(-0.001, "USD", "USD", RATE)).toBe("$0.00");
  });

  test("converted amounts are rounded to 2 dp", () => {
    // 100 / 1.29 = 77.5193...
    expect(toDisplayAmount(100, "USD", "GBP", RATE).amount).toBe(77.52);
    // 33.33 × 1.2345 = 41.146...
    expect(toDisplayAmount(33.33, "GBP", "USD", 1.2345).amount).toBe(41.15);
  });
});

describe("formatDisplayMoney", () => {
  test("formats in the display currency", () => {
    expect(formatDisplayMoney(1290, "USD", "GBP", RATE)).toBe("£1,000.00");
    expect(formatDisplayMoney(1290, "USD", "USD", RATE)).toBe("$1,290.00");
    expect(formatDisplayMoney(500, "GBP", "USD", RATE)).toBe("$645.00");
  });

  test("falls back to the native currency without a rate", () => {
    expect(formatDisplayMoney(1290, "USD", "GBP", null)).toBe("$1,290.00");
    expect(formatDisplayMoney(500, "GBP", "USD", null)).toBe("£500.00");
  });

  test("signed adds + to gains only", () => {
    expect(formatDisplayMoney(12.9, "USD", "GBP", RATE, { signed: true })).toBe("+£10.00");
    expect(formatDisplayMoney(-12.9, "USD", "GBP", RATE, { signed: true })).toBe("-£10.00");
    expect(formatDisplayMoney(0, "USD", "GBP", RATE, { signed: true })).toBe("£0.00");
  });
});

describe("formatSecondaryMoney", () => {
  test("shows the currency the primary display does not", () => {
    expect(formatSecondaryMoney(1290, "USD", "GBP", RATE)).toBe("$1,290.00");
    expect(formatSecondaryMoney(1290, "USD", "USD", RATE)).toBe("£1,000.00");
  });

  test("is null without a rate, rather than repeating the native figure", () => {
    expect(formatSecondaryMoney(1290, "USD", "GBP", null)).toBeNull();
    expect(formatSecondaryMoney(1290, "USD", "USD", null)).toBeNull();
  });

  test("uses a stored equivalent when there is one", () => {
    expect(formatSecondaryMoney(500, "GBP", "GBP", null, { known: { USD: 625 } })).toBe(
      "$625.00"
    );
  });
});

describe("todaysRate", () => {
  const today = "2026-11-30";

  test("returns today's receive rate", () => {
    expect(todaysRate({ receiveRate: 1.29, timestamp: "2026-11-30T08:15:00Z" }, today)).toBe(
      1.29
    );
  });

  test("null when no rate was entered", () => {
    expect(todaysRate({ receiveRate: null, timestamp: null }, today)).toBeNull();
  });

  test("null when the rate is from an earlier day (tab left open overnight)", () => {
    expect(
      todaysRate({ receiveRate: 1.29, timestamp: "2026-11-29T17:00:00Z" }, today)
    ).toBeNull();
  });

  test("null for an unusable rate", () => {
    expect(todaysRate({ receiveRate: 0, timestamp: "2026-11-30T08:15:00Z" }, today)).toBeNull();
  });

  test("accepts a rate without a timestamp", () => {
    expect(todaysRate({ receiveRate: 1.29, timestamp: null }, today)).toBe(1.29);
  });
});

describe("small helpers", () => {
  test("otherCurrency", () => {
    expect(otherCurrency("GBP")).toBe("USD");
    expect(otherCurrency("USD")).toBe("GBP");
  });

  test("isUsableRate", () => {
    expect(isUsableRate(1.29)).toBe(true);
    expect(isUsableRate(0)).toBe(false);
    expect(isUsableRate(null)).toBe(false);
    expect(isUsableRate(Number.NaN)).toBe(false);
  });
});
