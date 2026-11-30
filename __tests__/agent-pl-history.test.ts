/**
 * Tests for the stored Rate P/L history (components/agents/profitLossHistory.ts)
 * and the exact-decimal Rate P/L that matches public.agent_rate_pl() in
 * supabase/migrations/021_agent_pl_history.sql.
 */
import { describe, test, expect } from "vitest";
import {
  computeRateProfitLoss,
  rateProfitLossCents,
} from "@/components/agents/profitLoss";
import {
  buildPlHistory,
  mapRealisedRow,
  mapSnapshotRow,
  summarisePlHistory,
  type PlRealised,
  type PlSnapshot,
} from "@/components/agents/profitLossHistory";

function snap(date: string, pl: number, change: number | null, extra: Partial<PlSnapshot> = {}): PlSnapshot {
  return {
    businessDate: date,
    receiveRate: 1.3,
    basisRate: 1.25,
    balanceUsd: 10000,
    unrealisedPl: pl,
    previousDate: null,
    lockedInSincePrevious: 0,
    changePl: change,
    updatedAt: `${date}T08:00:00Z`,
    ...extra,
  };
}

function paid(id: string, date: string, time: string, locked: number, extra: Partial<PlRealised> = {}): PlRealised {
  return {
    id,
    businessDate: date,
    paidAt: `${date}T${time}Z`,
    amountReceivedGbp: 1000,
    amountPaidUsd: 1300,
    basisRate: 1.25,
    paymentRate: 1.3,
    balanceBeforeUsd: 10000,
    balanceAfterUsd: 8700,
    realisedPl: locked,
    carriedPl: 0,
    lockedInPl: locked,
    ...extra,
  };
}

describe("rateProfitLossCents (same maths as public.agent_rate_pl)", () => {
  test("exact decimal arithmetic, no floating-point drift", () => {
    // (1.29 − 1.25) × 10050 = 402 exactly; the float product is 401.99999…
    expect(rateProfitLossCents(1.29, 1.25, 10050)).toBe(40200);
    // 0.1 + 0.2 style traps
    expect(rateProfitLossCents(1.3, 1.2, 0.3)).toBe(3);
  });

  test("rounds half away from zero, like Postgres round(numeric, 2)", () => {
    // 0.000001 × 5000.00 = 0.005 → 0.01 ; negative → −0.01
    expect(rateProfitLossCents(1.250001, 1.25, 5000)).toBe(1);
    expect(rateProfitLossCents(1.25, 1.250001, 5000)).toBe(-1);
    // 0.000003 × 1500.00 = 0.0045 → 0.00
    expect(rateProfitLossCents(1.250003, 1.25, 1500)).toBe(0);
  });

  test("large balances stay exact", () => {
    expect(rateProfitLossCents(1.271234, 1.265432, 98765432.1)).toBe(
      // 0.005802 × 98,765,432.10 = 573,037.0370442 → 573,037.04
      57303704
    );
  });

  test("the headline uses it", () => {
    expect(computeRateProfitLoss(10050, 1.25, 1.29)).toBe(402);
    expect(computeRateProfitLoss(5000, 1.25, 1.250001)).toBe(0.01);
  });
});

describe("the client's example: +400 today, +409 tomorrow, then the agent pays", () => {
  // Agent owes $10,000; last deposit at 1.2500.
  const day1 = rateProfitLossCents(1.29, 1.25, 10000) / 100;
  const day2 = rateProfitLossCents(1.2909, 1.25, 10000) / 100;

  test("daily positions and the day-on-day change", () => {
    expect(day1).toBe(400);
    expect(day2).toBe(409);
    // change_pl = unrealised − previous unrealised + locked in since then
    expect(day2 - day1 + 0).toBe(9);
  });

  test("paying in full on day 2 locks in +409 and the day still shows +9", () => {
    // Paid at 1.2909: locked_in = (1.2909 − 1.25) × 10,000 = 409
    const locked = rateProfitLossCents(1.2909, 1.25, 10000) / 100;
    expect(locked).toBe(409);
    // Afterwards nothing is owed, so the stored unrealised is 0
    const change = 0 - day1 + locked;
    expect(change).toBe(9);
  });

  test("paying part on day 2 splits the lock-in between paid and still owed", () => {
    // Pays $4,000 of the $10,000
    const locked = rateProfitLossCents(1.2909, 1.25, 10000);
    const realised = rateProfitLossCents(1.2909, 1.25, 4000);
    const carried = locked - realised;
    expect([locked, realised, carried]).toEqual([40900, 16360, 24540]);
    // $6,000 still owed is now measured from 1.2909: 0 that day
    expect(rateProfitLossCents(1.2909, 1.2909, 6000)).toBe(0);
    expect((0 - 40000 + locked) / 100).toBe(9);
  });
});

describe("mapping database rows", () => {
  test("numeric strings become numbers, nulls stay null", () => {
    expect(
      mapSnapshotRow({
        business_date: "2026-11-30",
        receive_rate: "1.290900",
        basis_rate: null,
        balance_usd: "10000.00",
        unrealised_pl: "409.00",
        previous_date: "2026-11-29",
        locked_in_since_previous: "0.00",
        change_pl: "9.00",
        updated_at: "2026-11-30T08:00:00Z",
      })
    ).toEqual({
      businessDate: "2026-11-30",
      receiveRate: 1.2909,
      basisRate: null,
      balanceUsd: 10000,
      unrealisedPl: 409,
      previousDate: "2026-11-29",
      lockedInSincePrevious: 0,
      changePl: 9,
      updatedAt: "2026-11-30T08:00:00Z",
    });

    const r = mapRealisedRow({
      id: "x",
      business_date: "2026-11-30",
      paid_at: "2026-11-30T14:00:00Z",
      amount_received_gbp: "3098.61",
      amount_paid_usd: "4000.00",
      basis_rate: "1.250000",
      payment_rate: "1.290900",
      balance_before_usd: "10000.00",
      balance_after_usd: "6000.00",
      realised_pl: "163.60",
      carried_pl: "245.40",
      locked_in_pl: "409.00",
    });
    expect(r.lockedInPl).toBe(409);
    expect(r.basisRate).toBe(1.25);
    expect(r.realisedPl + r.carriedPl).toBe(409);
  });
});

describe("buildPlHistory", () => {
  test("newest first; on one date the day row comes before that day's payments", () => {
    const items = buildPlHistory(
      [snap("2026-11-28", 400, null), snap("2026-11-29", 0, 9), snap("2026-11-30", 12, 12)],
      [
        paid("p1", "2026-11-29", "10:00:00", 200),
        paid("p2", "2026-11-29", "15:00:00", 209),
      ]
    );
    expect(items.map((i) => i.key)).toEqual([
      "day-2026-11-30",
      "day-2026-11-29",
      "payment-p2",
      "payment-p1",
      "day-2026-11-28",
    ]);
  });

  test("a payment on a day without a snapshot still appears", () => {
    const items = buildPlHistory([snap("2026-11-28", 400, null)], [paid("p", "2026-11-29", "10:00:00", 1)]);
    expect(items.map((i) => i.kind)).toEqual(["payment", "day"]);
  });

  test("empty", () => {
    expect(buildPlHistory([], [])).toEqual([]);
  });
});

describe("summarisePlHistory", () => {
  test("totals in cents, today's snapshot and reconciliation with the live figure", () => {
    const s = summarisePlHistory({
      snapshots: [snap("2026-11-30", 12.34, 3.1), snap("2026-11-29", 9.24, null)],
      realised: [
        paid("a", "2026-11-20", "10:00:00", 0.1, { realisedPl: 0.1, carriedPl: 0 }),
        paid("b", "2026-11-25", "10:00:00", 0.2, { realisedPl: 0.05, carriedPl: 0.15 }),
      ],
      liveTotal: 12.34,
      today: "2026-11-30",
    });
    expect(s.today?.changePl).toBe(3.1);
    expect(s.mismatch).toBe(false);
    expect(s.totalLockedIn).toBe(0.3);
    expect(s.totalRealised).toBe(0.15);
    expect(s.totalCarried).toBe(0.15);
    expect(s.paymentCount).toBe(2);
    expect(s.trackingSince).toBe("2026-11-20");
  });

  test("flags a stored figure that disagrees with the live one", () => {
    const s = summarisePlHistory({
      snapshots: [snap("2026-11-30", 400, null)],
      realised: [],
      liveTotal: 409,
      today: "2026-11-30",
    });
    expect(s.mismatch).toBe(true);
  });

  test("no live figure matches a stored 0 (nothing owed after paying)", () => {
    const s = summarisePlHistory({
      snapshots: [snap("2026-11-30", 0, 9)],
      realised: [],
      liveTotal: null,
      today: "2026-11-30",
    });
    expect(s.mismatch).toBe(false);
  });

  test("no snapshot today: nothing to compare", () => {
    const s = summarisePlHistory({ snapshots: [], realised: [], liveTotal: 50, today: "2026-11-30" });
    expect(s).toMatchObject({ today: null, mismatch: false, totalLockedIn: 0, trackingSince: null });
  });
});
