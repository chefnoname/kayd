import { describe, test, expect } from "vitest";
import {
  buildDepositHistory,
  checkReleaseAmount,
  depositState,
  totalHeld,
} from "../components/deposits/history";
import type { DepositMovement } from "../components/deposits/types";

function movement(partial: Partial<DepositMovement>): DepositMovement {
  return {
    id: "m",
    kind: "release",
    amount_usd: 0,
    released_to: null,
    note: null,
    occurred_at: "2026-11-01T10:00:00Z",
    created_at: "2026-11-01T10:00:00Z",
    created_by_name: null,
    backfilled: false,
    ...partial,
  };
}

const base = {
  id: "d1",
  amount_usd: 10000,
  balance_usd: 10000,
  date_received: "2026-10-30",
  recorded_by: "Hodan",
};

describe("buildDepositHistory", () => {
  test("a deposit with no movements is just the opening entry", () => {
    const h = buildDepositHistory(base, []);
    expect(h.entries).toHaveLength(1);
    expect(h.entries[0]).toMatchObject({
      kind: "deposit",
      date: "2026-10-30",
      change: 10000,
      balance: 10000,
      by: "Hodan",
    });
    expect(h.closingBalance).toBe(10000);
    expect(h.matchesStoredBalance).toBe(true);
  });

  test("partial releases run the balance down to zero, in time order", () => {
    const h = buildDepositHistory({ ...base, balance_usd: 0 }, [
      // given out of order on purpose
      movement({
        id: "second",
        amount_usd: 5000,
        occurred_at: "2026-11-10T09:00:00Z",
        released_to: "Abdi",
        created_by_name: "Faisal",
      }),
      movement({
        id: "first",
        amount_usd: 5000,
        occurred_at: "2026-11-02T09:00:00Z",
        released_to: "Abdi",
        note: "first half",
        created_by_name: "Hodan",
      }),
    ]);
    expect(h.entries.map((e) => [e.id, e.change, e.balance])).toEqual([
      ["opening-d1", 10000, 10000],
      ["first", -5000, 5000],
      ["second", -5000, 0],
    ]);
    expect(h.entries[1]).toMatchObject({ note: "first half", by: "Hodan", releasedTo: "Abdi" });
    expect(h.closingBalance).toBe(0);
    expect(h.matchesStoredBalance).toBe(true);
  });

  test("recovered amount edits are signed adjustments", () => {
    // Abdi Yusuf: deposited 2,000, amount later edited down to 1,000.
    const h = buildDepositHistory(
      { ...base, amount_usd: 2000, balance_usd: 1000 },
      [movement({ id: "adj", kind: "adjustment", amount_usd: -1000, backfilled: true })]
    );
    expect(h.entries.map((e) => [e.kind, e.change, e.balance])).toEqual([
      ["deposit", 2000, 2000],
      ["adjustment", -1000, 1000],
    ]);
    expect(h.entries[1].backfilled).toBe(true);
  });

  test("cent amounts do not drift", () => {
    const h = buildDepositHistory(
      { ...base, amount_usd: 0.3, balance_usd: 0 },
      [movement({ id: "a", amount_usd: 0.1 }), movement({ id: "b", amount_usd: 0.2, created_at: "2026-11-01T10:00:01Z" })]
    );
    expect(h.closingBalance).toBe(0);
    expect(h.matchesStoredBalance).toBe(true);
  });

  test("flags a stored balance that disagrees with the trail", () => {
    const h = buildDepositHistory({ ...base, balance_usd: 4000 }, [
      movement({ amount_usd: 5000 }),
    ]);
    expect(h.closingBalance).toBe(5000);
    expect(h.matchesStoredBalance).toBe(false);
  });
});

describe("checkReleaseAmount", () => {
  test("accepts the full remaining balance", () => {
    expect(checkReleaseAmount("5000", 5000)).toEqual({ ok: true, amount: 5000 });
  });

  test("accepts a part of the balance", () => {
    expect(checkReleaseAmount(" 1234.56 ", 5000)).toEqual({ ok: true, amount: 1234.56 });
  });

  test("never more than what remains", () => {
    const r = checkReleaseAmount("5000.01", 5000);
    expect(r.ok).toBe(false);
  });

  test("rejects zero, negatives, blanks, junk and sub-cent amounts", () => {
    for (const raw of ["0", "-1", "", "   ", "abc", "1.005"]) {
      expect(checkReleaseAmount(raw, 5000).ok).toBe(false);
    }
  });

  test("handles float-y inputs like 0.29", () => {
    expect(checkReleaseAmount("0.29", 0.29)).toEqual({ ok: true, amount: 0.29 });
  });
});

describe("depositState and totalHeld", () => {
  test("held, part released and released", () => {
    expect(depositState({ status: "held", amount_usd: 100, balance_usd: 100 })).toBe("held");
    expect(depositState({ status: "held", amount_usd: 100, balance_usd: 40 })).toBe("partial");
    expect(depositState({ status: "released", amount_usd: 100, balance_usd: 0 })).toBe("released");
  });

  test("total held sums remaining balances, not original amounts", () => {
    expect(
      totalHeld([
        { status: "held", balance_usd: 5000 },
        { status: "held", balance_usd: 0.1 },
        { status: "held", balance_usd: 0.2 },
        { status: "released", balance_usd: 0 },
      ])
    ).toBe(5000.3);
  });
});
