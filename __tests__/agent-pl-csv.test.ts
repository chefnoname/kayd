/**
 * Tests for the agent detail view's history table cut (lastBusinessDays) and
 * the "Download history" CSV (components/agents/plHistoryCsv.ts).
 */
import { describe, test, expect } from "vitest";
import {
  buildPlHistory,
  lastBusinessDays,
  type PlRealised,
  type PlSnapshot,
} from "@/components/agents/profitLossHistory";
import {
  buildPlCsvRows,
  csvCell,
  monthsBefore,
  plCsvFilename,
  plCsvToString,
  plCsvWindow,
  type CsvRateEntry,
} from "@/components/agents/plHistoryCsv";

function snap(date: string, pl: number, change: number | null, extra: Partial<PlSnapshot> = {}): PlSnapshot {
  return {
    businessDate: date,
    receiveRate: 1.29,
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

function paid(id: string, date: string, extra: Partial<PlRealised> = {}): PlRealised {
  return {
    id,
    businessDate: date,
    paidAt: `${date}T10:00:00Z`,
    amountReceivedGbp: 1000,
    amountPaidUsd: 1250,
    basisRate: 1.2,
    paymentRate: 1.25,
    balanceBeforeUsd: 11250,
    balanceAfterUsd: 10000,
    realisedPl: 52.08,
    carriedPl: 416.67,
    lockedInPl: 468.75,
    ...extra,
  };
}

function rate(date: string, receiveRate: number, time = "08:00:00"): CsvRateEntry {
  return { date, createdAt: `${date}T${time}Z`, receiveRate };
}

describe("lastBusinessDays (history table)", () => {
  test("keeps only the 3 most recent dates that have rows, payments included", () => {
    const items = buildPlHistory(
      [
        snap("2026-11-30", 320, 7.2),
        snap("2026-11-27", 312.8, 1),
        snap("2026-11-26", 311.8, 2),
        snap("2026-11-25", 309.8, null),
      ],
      [paid("p1", "2026-11-28"), paid("p0", "2026-11-25")]
    );
    const cut = lastBusinessDays(items, 3);
    expect(cut.map((i) => `${i.kind}:${i.date}`)).toEqual([
      "day:2026-11-30",
      "payment:2026-11-28",
      "day:2026-11-27",
    ]);
  });

  test("a date with a day row and payments keeps them all", () => {
    const items = buildPlHistory(
      [snap("2026-11-30", 320, 7.2), snap("2026-11-29", 1, 1), snap("2026-11-28", 1, 1), snap("2026-11-27", 1, 1)],
      [paid("a", "2026-11-30"), paid("b", "2026-11-30", { paidAt: "2026-11-30T11:00:00Z" })]
    );
    const cut = lastBusinessDays(items, 3);
    expect(cut).toHaveLength(5);
    expect(cut.filter((i) => i.date === "2026-11-30")).toHaveLength(3);
    expect(cut.some((i) => i.date === "2026-11-27")).toBe(false);
  });

  test("fewer than 3 dates: everything; empty stays empty", () => {
    const items = buildPlHistory([snap("2026-11-30", 1, null)], []);
    expect(lastBusinessDays(items, 3)).toHaveLength(1);
    expect(lastBusinessDays([], 3)).toEqual([]);
  });
});

describe("monthsBefore / plCsvWindow", () => {
  test("calendar months, clamped to the end of a shorter month", () => {
    expect(monthsBefore("2026-11-30", 6)).toBe("2026-05-30");
    expect(monthsBefore("2026-08-31", 6)).toBe("2026-02-28");
    expect(monthsBefore("2026-03-15", 6)).toBe("2025-09-15");
    expect(monthsBefore("2028-08-31", 6)).toBe("2028-02-29");
  });

  test("starts at the last deposit's date", () => {
    expect(plCsvWindow("2026-11-30", "2026-11-20")).toEqual({ from: "2026-11-20", to: "2026-11-30" });
  });

  test("never more than 6 months back", () => {
    expect(plCsvWindow("2026-11-30", "2025-01-01")).toEqual({ from: "2026-05-30", to: "2026-11-30" });
  });

  test("null without a deposit", () => {
    expect(plCsvWindow("2026-11-30", null)).toBeNull();
  });
});

describe("buildPlCsvRows", () => {
  const today = "2026-11-30";
  const lastDeposit = { date: "2026-11-25", rate: 1.25 };

  test("window starts at the last deposit: older rows are left out", () => {
    const rows = buildPlCsvRows({
      today,
      lastDeposit,
      balanceUsd: 10000,
      snapshots: [snap("2026-11-30", 320, 7.2)],
      realised: [paid("old", "2026-11-10"), paid("last", "2026-11-25")],
      rateEntries: [rate("2026-11-24", 1.3), rate("2026-11-25", 1.26), rate("2026-11-27", 1.27)],
    });
    expect(rows.map((r) => `${r.date} ${r.event} ${r.source}`)).toEqual([
      "2026-11-25 Agent paid stored",
      "2026-11-25 Daily position calculated",
      "2026-11-27 Daily position calculated",
      "2026-11-30 Daily position stored",
    ]);
  });

  test("calculated days use the same formula, the last deposit's rate and today's balance", () => {
    const rows = buildPlCsvRows({
      today,
      lastDeposit,
      balanceUsd: 10000,
      snapshots: [],
      realised: [],
      // Two entries on the 26th: the later one counts
      rateEntries: [rate("2026-11-26", 1.2, "17:00:00"), rate("2026-11-26", 1.29, "09:00:00"), rate("2026-11-27", 1.2909)],
    });
    expect(rows).toHaveLength(2);
    // £8,000 × (1.20 − 1.25) = −400
    expect(rows[0]).toMatchObject({
      date: "2026-11-26",
      receiveRate: 1.2,
      basisRate: 1.25,
      outstandingUsd: 10000,
      pounds: 8000,
      plUsd: -400,
      changeUsd: null,
      source: "calculated",
    });
    // £8,000 × 0.0409 = 327.20; change 327.20 − (−400)
    expect(rows[1]).toMatchObject({ plUsd: 327.2, changeUsd: 727.2, source: "calculated" });
    expect(rows[1].notes).toMatch(/today's balance/);
  });

  test("stored rows are preferred over calculated ones on the same date", () => {
    const rows = buildPlCsvRows({
      today,
      lastDeposit,
      balanceUsd: 10000,
      snapshots: [snap("2026-11-27", 99.99, 5, { receiveRate: 1.26 })],
      realised: [],
      rateEntries: [rate("2026-11-26", 1.27), rate("2026-11-27", 1.3)],
      storedSince: "2026-11-26",
    });
    // The 26th is on/after storedSince with no snapshot: no row is invented.
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: "2026-11-27", plUsd: 99.99, changeUsd: 5, source: "stored" });

    const before = buildPlCsvRows({
      today,
      lastDeposit,
      balanceUsd: 10000,
      snapshots: [snap("2026-11-27", 99.99, null, { receiveRate: 1.26 })],
      realised: [],
      rateEntries: [rate("2026-11-26", 1.27), rate("2026-11-27", 1.3)],
      storedSince: "2026-11-30",
    });
    expect(before.map((r) => `${r.date} ${r.source}`)).toEqual(["2026-11-26 calculated", "2026-11-27 stored"]);
    // First stored day has no stored change: it follows on from the calculated day
    // (£8,000 × 0.02 = 160 → 99.99).
    expect(before[1].changeUsd).toBe(-60.01);
  });

  test("change counts payments locked in since the previous day", () => {
    const rows = buildPlCsvRows({
      today,
      lastDeposit: { date: "2026-11-01", rate: 1.25 },
      balanceUsd: 10000,
      snapshots: [snap("2026-11-28", 100, null), snap("2026-11-30", 50, null)],
      realised: [paid("p", "2026-11-29", { lockedInPl: 30 })],
      rateEntries: [],
    });
    expect(rows.map((r) => r.event)).toEqual(["Daily position", "Agent paid", "Daily position"]);
    expect(rows[2].changeUsd).toBe(-20);
  });

  test("6-month cap: nothing before 6 months ago", () => {
    const rows = buildPlCsvRows({
      today,
      lastDeposit: { date: "2026-01-10", rate: 1.25 },
      balanceUsd: 10000,
      snapshots: [],
      realised: [paid("p", "2026-01-10")],
      rateEntries: [rate("2026-05-29", 1.3), rate("2026-05-30", 1.3), rate("2026-11-29", 1.3)],
    });
    expect(rows.map((r) => r.date)).toEqual(["2026-05-30", "2026-11-29"]);
  });

  test("empty: no deposit, nothing owed, or nothing in the window", () => {
    const base = { today, snapshots: [], realised: [], rateEntries: [rate("2026-11-27", 1.3)] };
    expect(buildPlCsvRows({ ...base, lastDeposit: null, balanceUsd: 10000 })).toEqual([]);
    expect(buildPlCsvRows({ ...base, lastDeposit, balanceUsd: 0 })).toEqual([]);
    expect(buildPlCsvRows({ ...base, lastDeposit: { date: "2026-11-28", rate: 1.25 }, balanceUsd: 10000 })).toEqual([]);
  });
});

describe("CSV text", () => {
  test("header, unformatted numbers, rates to 4-6 dp, escaping", () => {
    const rows = buildPlCsvRows({
      today: "2026-11-30",
      lastDeposit: { date: "2026-11-25", rate: 1.25 },
      balanceUsd: 1000,
      snapshots: [],
      realised: [paid("p", "2026-11-25", { basisRate: 1.234567, realisedPl: -45.1, carriedPl: 0, lockedInPl: -45.1 })],
      rateEntries: [rate("2026-11-26", 1.2)],
    });
    const lines = plCsvToString(rows).trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "Date,Event,Receive rate,Rate on last deposit,Outstanding (USD),Pounds (GBP),P/L (USD),Change vs previous day (USD),Source,Notes"
    );
    expect(lines[1]).toMatch(/^2026-11-25,Agent paid,1\.2500,1\.234567,11250\.00,9112\.51,-45\.10,,stored,"Paid £1000\.00 = \$1250\.00; outstanding after \$10000\.00\. Locked in: -45\.10 on the amount paid, 0\.00 on the balance still owed\."$/);
    // 1000 ÷ 1.25 = £800 × −0.05 = −40
    expect(lines[2]).toMatch(/^2026-11-26,Daily position,1\.2000,1\.2500,1000\.00,800\.00,-40\.00,,calculated,/);
  });

  test("csvCell quotes and neutralises formulas but leaves negative numbers alone", () => {
    expect(csvCell("-45.10")).toBe("-45.10");
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell(null)).toBe("");
  });

  test("filename from the agent's name and the dates", () => {
    expect(plCsvFilename("Amina Yusuf / Café", { from: "2026-11-01", to: "2026-11-30" })).toBe(
      "rate-pl-amina-yusuf-cafe-2026-11-01-to-2026-11-30.csv"
    );
    expect(plCsvFilename("  ", { from: "2026-11-01", to: "2026-11-30" })).toBe(
      "rate-pl-agent-2026-11-01-to-2026-11-30.csv"
    );
  });
});
