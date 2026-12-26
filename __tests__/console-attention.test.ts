import { describe, expect, it } from "vitest";
import { buildAttention, daysUntil, matches, orgHealth } from "../lib/console/attention";
import { personStatus, toOrgRow, toSubscriptionRow } from "../lib/console/rows";
import type { OrgSummary, PersonSummary } from "../lib/console/queries";

const NOW = new Date("2026-12-26T09:00:00Z");

function org(over: Partial<OrgSummary> = {}): OrgSummary {
  return {
    id: "o1",
    name: "Northgate",
    status: "active",
    createdAt: "2026-06-09T10:00:00Z",
    adminName: "Amina",
    people: 3,
    locations: 2,
    lastActivity: "2026-12-26T08:00:00Z",
    renewsOn: "2027-01-14",
    trialEndsOn: null,
    plan: "Standard",
    priceGbpMonthly: 49,
    ...over,
  };
}

function person(over: Partial<PersonSummary> = {}): PersonSummary {
  return {
    id: "p1",
    name: "Jamal",
    email: "jamal@example.com",
    role: "staff",
    organisationId: "o1",
    organisationName: "Northgate",
    lockedAt: null,
    lockedReason: null,
    lastActive: "2026-12-25T08:00:00Z",
    ...over,
  };
}

describe("daysUntil", () => {
  it("counts whole days and goes negative once the day has passed", () => {
    expect(daysUntil("2026-12-29", NOW)).toBe(3);
    expect(daysUntil("2026-12-26", NOW)).toBe(0);
    expect(daysUntil("2026-12-01", NOW)).toBe(-25);
    expect(daysUntil(null, NOW)).toBeNull();
    expect(daysUntil("not a day", NOW)).toBeNull();
  });
});

describe("orgHealth", () => {
  it("is healthy when used recently and nothing is due", () => {
    expect(orgHealth(org(), NOW)).toEqual({ tone: "ok", label: "Healthy" });
  });

  it("puts suspension and overdue renewals first", () => {
    expect(orgHealth(org({ status: "suspended", renewsOn: "2026-12-01" }), NOW).label).toBe("Suspended");
    expect(orgHealth(org({ renewsOn: "2026-12-01" }), NOW)).toEqual({ tone: "bad", label: "Overdue" });
    expect(orgHealth(org({ status: "trial", trialEndsOn: "2026-12-20" }), NOW).label).toBe("Trial ended");
  });

  it("flags quiet, unused and soon-due organisations", () => {
    expect(orgHealth(org({ lastActivity: "2026-12-10T08:00:00Z" }), NOW).label).toBe("Quiet 16 days");
    expect(orgHealth(org({ lastActivity: null }), NOW).label).toBe("Never used");
    expect(orgHealth(org({ people: 0 }), NOW).label).toBe("No people");
    expect(orgHealth(org({ renewsOn: "2026-12-29" }), NOW).label).toBe("Renewal due");
    expect(orgHealth(org({ status: "trial", trialEndsOn: "2026-12-30" }), NOW).label).toBe("Trial ending");
  });

  it("keeps every label short enough for one line", () => {
    const cases = [
      org(),
      org({ status: "suspended" }),
      org({ renewsOn: "2026-12-01" }),
      org({ lastActivity: "2024-01-01T00:00:00Z" }),
      org({ lastActivity: null }),
      org({ status: "trial", trialEndsOn: "2026-12-30" }),
    ];
    for (const c of cases) expect(orgHealth(c, NOW).label.length).toBeLessThanOrEqual(16);
  });
});

describe("buildAttention", () => {
  it("is empty when nothing needs doing", () => {
    expect(buildAttention([org()], [person()], NOW)).toEqual([]);
  });

  it("lists one line per organisation, most urgent first, then locked people", () => {
    const items = buildAttention(
      [
        org({ id: "quiet", name: "Riverside", lastActivity: "2026-12-01T08:00:00Z" }),
        org({ id: "soon", name: "Sahal", renewsOn: "2026-12-29" }),
        org({ id: "late", name: "Crescent", renewsOn: "2026-12-01" }),
        org({ id: "fine", name: "Bluebird" }),
      ],
      [person({ lockedAt: "2026-12-24T10:00:00Z", lockedReason: "left the company" })],
      NOW
    );
    expect(items.map((i) => i.tag)).toEqual(["Overdue", "Renewal", "Quiet", "Locked"]);
    expect(items[0].title).toBe("Crescent is 25 days overdue");
    expect(items[1].title).toBe("Sahal renews in 3 days");
    expect(items[3].href).toBe("/console/people/p1");
    expect(items[3].detail).toContain("left the company");
  });

  it("does not nag about a suspended organisation's renewal as well", () => {
    const items = buildAttention([org({ status: "suspended", renewsOn: "2026-12-01" })], [], NOW);
    expect(items).toHaveLength(1);
    expect(items[0].tag).toBe("Suspended");
  });
});

describe("grid rows", () => {
  it("formats an organisation for the grid", () => {
    const row = toOrgRow(org({ renewsOn: "2026-12-29" }), NOW);
    expect(row.statusLabel).toBe("Active");
    expect(row.healthLabel).toBe("Renewal due");
    expect(row.dueText).toBe("Renews Tue, 29 Dec 2026");
  });

  it("says how far away the next subscription date is", () => {
    expect(toSubscriptionRow(org({ renewsOn: "2026-12-01" }), NOW).dueNote).toBe("25 days overdue");
    expect(toSubscriptionRow(org({ renewsOn: "2026-12-27" }), NOW).dueNote).toBe("In 1 day");
    expect(toSubscriptionRow(org({ renewsOn: null }), NOW).dueText).toBeNull();
  });

  it("labels a person as locked, never signed in, inactive or active", () => {
    expect(personStatus("2026-12-24T10:00:00Z", null, NOW).label).toBe("Locked");
    expect(personStatus(null, null, NOW).label).toBe("Never signed in");
    expect(personStatus(null, "2026-11-06T10:00:00Z", NOW).label).toBe("Inactive 49 days");
    expect(personStatus(null, "2026-12-25T10:00:00Z", NOW).label).toBe("Active");
  });
});

describe("matches", () => {
  it("ignores case and empty searches", () => {
    expect(matches("", "anything")).toBe(true);
    expect(matches("AMINA", "Northgate", "Amina Yusuf")).toBe(true);
    expect(matches("zed", "Northgate", null)).toBe(false);
  });
});
