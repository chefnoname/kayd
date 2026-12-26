/**
 * Turns what the console loads into ready-to-show grid rows. Done on the
 * server so dates are formatted once, in UK time, and grids stay dumb.
 */
import type { ActivityLine, OrgSummary, PersonSummary } from "@/lib/console/queries";
import type {
  ActivityGridRow,
  OrgRow,
  PersonRow,
  SubscriptionRow,
} from "@/components/console/ConsoleGrid";
import { daysUntil, dueDay, orgHealth, type Tone } from "@/lib/console/attention";
import { daysAgo, formatDate, formatDateTime } from "@/lib/console/format";

const ORG_STATUS: Record<OrgSummary["status"], { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "ok" },
  trial: { label: "Trial", tone: "warn" },
  suspended: { label: "Suspended", tone: "bad" },
};

/** "Renews Tue, 29 Dec 2026", "Trial ends …", or null when no date is set. */
export function dueLine(o: Pick<OrgSummary, "status" | "trialEndsOn" | "renewsOn">): string | null {
  const day = dueDay(o);
  if (!day) return null;
  return `${o.status === "trial" ? "Trial ends" : "Renews"} ${formatDate(day)}`;
}

export function toOrgRow(o: OrgSummary, now = new Date()): OrgRow {
  const health = orgHealth(o, now);
  return {
    id: o.id,
    name: o.name,
    adminName: o.adminName,
    statusLabel: ORG_STATUS[o.status].label,
    statusTone: ORG_STATUS[o.status].tone,
    healthLabel: health.label,
    healthTone: health.tone,
    people: o.people,
    locations: o.locations,
    lastActivity: o.lastActivity,
    lastActivityText: formatDateTime(o.lastActivity),
    plan: o.plan,
    due: dueDay(o),
    dueText: dueLine(o),
  };
}

/** Same rules as PersonStatusPill. */
export function personStatus(
  lockedAt: string | null,
  lastActive: string | null,
  now = new Date()
): { label: string; tone: Tone } {
  if (lockedAt) return { label: "Locked", tone: "bad" };
  const inactive = daysAgo(lastActive, now);
  if (inactive === null) return { label: "Never signed in", tone: "info" };
  if (inactive >= 14) return { label: `Inactive ${inactive} days`, tone: "warn" };
  return { label: "Active", tone: "ok" };
}

export function toPersonRow(p: PersonSummary, now = new Date()): PersonRow {
  const status = personStatus(p.lockedAt, p.lastActive, now);
  return {
    id: p.id,
    name: p.name,
    email: p.email,
    roleLabel: p.role === "admin" ? "Admin" : "Staff",
    isAdmin: p.role === "admin",
    organisationId: p.organisationId,
    organisationName: p.organisationName,
    lastActive: p.lastActive,
    lastActiveText: formatDateTime(p.lastActive),
    statusLabel: status.label,
    statusTone: status.tone,
  };
}

const ACTIVITY_TONE: Record<ActivityLine["tone"], Tone> = {
  money: "ok",
  edit: "warn",
  delete: "bad",
  neutral: "info",
};

export function toActivityRow(l: ActivityLine, showAmounts: boolean): ActivityGridRow {
  return {
    id: l.id,
    createdAt: l.createdAt,
    whenText: formatDateTime(l.createdAt),
    organisationName: l.organisationName,
    actorName: l.actorName,
    label: l.label,
    tone: ACTIVITY_TONE[l.tone],
    detail: l.detail,
    amountText: l.amount ?? (!showAmounts && l.tone === "money" ? "Hidden" : ""),
  };
}

export function toSubscriptionRow(o: OrgSummary, now = new Date()): SubscriptionRow {
  const due = dueDay(o);
  const inDays = daysUntil(due, now);
  return {
    id: o.id,
    organisationId: o.id,
    name: o.name,
    status: o.status,
    plan: o.plan,
    priceGbpMonthly: o.priceGbpMonthly,
    renewsOn: o.renewsOn,
    trialEndsOn: o.trialEndsOn,
    statusLabel: ORG_STATUS[o.status].label,
    statusTone: ORG_STATUS[o.status].tone,
    priceText: o.priceGbpMonthly !== null ? `£${o.priceGbpMonthly.toFixed(2)}` : null,
    due,
    dueText: due ? formatDate(due) : null,
    dueNote:
      inDays === null
        ? null
        : inDays < 0
          ? `${-inDays} ${inDays === -1 ? "day" : "days"} overdue`
          : inDays === 0
            ? "Today"
            : `In ${inDays} ${inDays === 1 ? "day" : "days"}`,
    dueTone: inDays !== null && inDays < 0 ? "bad" : inDays !== null && inDays <= 7 ? "warn" : "info",
  };
}
