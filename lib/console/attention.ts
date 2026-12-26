/**
 * What needs Kayd's attention across client organisations: the Overview list
 * and the health column. Pure functions over what the console already loads.
 */
import type { OrgSummary, PersonSummary } from "@/lib/console/queries";
import { daysAgo, formatDate } from "@/lib/console/format";

export type Tone = "ok" | "warn" | "bad" | "info";

/** Days after which an organisation with no activity counts as quiet. */
export const QUIET_DAYS = 14;
/** A renewal or trial end this close is worth a look. */
export const DUE_SOON_DAYS = 7;

/** Whole days from today (UTC) to a yyyy-mm-dd day. Negative when it has passed. */
export function daysUntil(day: string | null, now = new Date()): number | null {
  if (!day) return null;
  const then = Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(then)) return null;
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.round((then - today) / 86_400_000);
}

/** The date an organisation's plan next needs attention: trial end or renewal. */
export function dueDay(o: Pick<OrgSummary, "status" | "trialEndsOn" | "renewsOn">): string | null {
  return o.status === "trial" ? o.trialEndsOn ?? o.renewsOn : o.renewsOn;
}

const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);

/** One short label for how an organisation is doing. Labels stay under 16 characters. */
export function orgHealth(o: OrgSummary, now = new Date()): { tone: Tone; label: string } {
  if (o.status === "suspended") return { tone: "bad", label: "Suspended" };
  const due = daysUntil(dueDay(o), now);
  if (due !== null && due < 0) return { tone: "bad", label: o.status === "trial" ? "Trial ended" : "Overdue" };
  if (o.people === 0) return { tone: "warn", label: "No people" };
  const quiet = daysAgo(o.lastActivity, now);
  if (quiet === null) return { tone: "warn", label: "Never used" };
  if (quiet >= QUIET_DAYS) return { tone: "warn", label: `Quiet ${days(quiet)}` };
  if (due !== null && due <= DUE_SOON_DAYS) {
    return { tone: "warn", label: o.status === "trial" ? "Trial ending" : "Renewal due" };
  }
  return { tone: "ok", label: "Healthy" };
}

export type AttentionItem = {
  key: string;
  tone: Exclude<Tone, "ok">;
  /** One word for the pill. */
  tag: string;
  title: string;
  detail: string;
  href: string;
  action: string;
};

const ORDER: Record<AttentionItem["tone"], number> = { bad: 0, warn: 1, info: 2 };

/** Everything worth acting on, most urgent first. One line per organisation at most, plus locked people. */
export function buildAttention(
  orgs: OrgSummary[],
  people: PersonSummary[],
  now = new Date()
): AttentionItem[] {
  const items: AttentionItem[] = [];

  for (const o of orgs) {
    const href = `/console/organisations/${o.id}`;
    const due = daysUntil(dueDay(o), now);
    const dueText = formatDate(dueDay(o));
    const quiet = daysAgo(o.lastActivity, now);
    const base = { key: `org-${o.id}`, href, action: "Open organisation" };

    if (o.status === "suspended") {
      items.push({
        ...base,
        tone: "bad",
        tag: "Suspended",
        title: `${o.name} is suspended`,
        detail: "No one there can sign in until you reactivate it.",
      });
    } else if (due !== null && due < 0) {
      items.push({
        ...base,
        tone: "bad",
        tag: "Overdue",
        title:
          o.status === "trial"
            ? `${o.name}'s trial ended ${days(-due)} ago`
            : `${o.name} is ${days(-due)} overdue`,
        detail: o.status === "trial" ? `The trial ended ${dueText}.` : `Renewal was due ${dueText}.`,
      });
    } else if (due !== null && due <= DUE_SOON_DAYS) {
      const when = due === 0 ? "today" : `in ${days(due)}`;
      items.push({
        ...base,
        tone: "warn",
        tag: o.status === "trial" ? "Trial" : "Renewal",
        title: o.status === "trial" ? `${o.name}'s trial ends ${when}` : `${o.name} renews ${when}`,
        detail: o.status === "trial" ? `Ends ${dueText}.` : `Renews ${dueText}.`,
      });
    } else if (o.people === 0) {
      items.push({
        ...base,
        tone: "info",
        tag: "Set-up",
        title: `${o.name} has no people yet`,
        detail: `Created ${formatDate(o.createdAt)}.`,
      });
    } else if (quiet === null || quiet >= QUIET_DAYS) {
      items.push({
        ...base,
        tone: "info",
        tag: "Quiet",
        title:
          quiet === null ? `No one at ${o.name} has signed in yet` : `${o.name} has been quiet for ${days(quiet)}`,
        detail: quiet === null ? `Created ${formatDate(o.createdAt)}.` : `Last active ${formatDate(o.lastActivity)}.`,
      });
    }
  }

  for (const p of people) {
    if (!p.lockedAt) continue;
    items.push({
      key: `person-${p.id}`,
      tone: "info",
      tag: "Locked",
      title: `${p.name} at ${p.organisationName} is locked`,
      detail: `Locked ${formatDate(p.lockedAt)}. Reason: ${p.lockedReason ?? "none given"}.`,
      href: `/console/people/${p.id}`,
      action: "Open person",
    });
  }

  return items.sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
}

/** Case-insensitive match of a search box against several fields. */
export function matches(q: string, ...fields: (string | null | undefined)[]): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return fields.some((f) => (f ?? "").toLowerCase().includes(needle));
}
