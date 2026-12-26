import Link from "next/link";
import { ArrowRight, CalendarDays, Download, KeyRound, LogIn, type LucideIcon } from "lucide-react";
import { loadActivity, loadOrganisations, loadPeople } from "@/lib/console/queries";
import { buildAttention, type AttentionItem } from "@/lib/console/attention";
import { toActivityRow } from "@/lib/console/rows";
import { daysAgo, formatDate } from "@/lib/console/format";
import { ActivityGrid } from "@/components/console/grids";
import { checkServices } from "@/lib/console/health";
import styles from "../console.module.css";

export const dynamic = "force-dynamic";

const TAG_CLASS: Record<AttentionItem["tone"], string> = {
  bad: styles.pillBad,
  warn: styles.pillWarn,
  info: styles.pillInfo,
};

const QUICK: { href: string; title: string; note: string; icon: LucideIcon }[] = [
  { href: "/console/organisations", title: "Open a client's account", note: "See Kayd exactly as they do", icon: LogIn },
  { href: "/console/people", title: "Reset someone's access", note: "Reset link, sign out or lock", icon: KeyRound },
  { href: "/console/activity", title: "Export activity", note: "CSV for any dates", icon: Download },
  { href: "/console/subscriptions", title: "Update a subscription", note: "Plan, price and renewal date", icon: CalendarDays },
];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function OverviewPage() {
  const [orgs, people, activity, services] = await Promise.all([
    loadOrganisations(),
    loadPeople(),
    loadActivity({ org: null, person: null, type: null, from: null, to: null }, false, 8),
    checkServices(),
  ]);
  const now = new Date();
  const attention = buildAttention(orgs, people, now);

  const count = (s: string) => orgs.filter((o) => o.status === s).length;
  const activeToday = orgs.filter((o) => daysAgo(o.lastActivity, now) === 0).length;
  const thisWeek = people.filter((p) => {
    const d = daysAgo(p.lastActive, now);
    return d !== null && d < 7;
  }).length;
  const paying = orgs.filter((o) => o.status === "active" && o.priceGbpMonthly !== null);
  const monthly = paying.reduce((sum, o) => sum + (o.priceGbpMonthly ?? 0), 0);

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Overview</h1>
          <p className={styles.lede}>
            {formatDate(now.toISOString())}.{" "}
            {attention.length === 0
              ? "Nothing needs you today."
              : `${plural(attention.length, "thing needs", "things need")} you today.`}
          </p>
        </div>
      </header>

      <section aria-label="Summary" className={styles.stats}>
        <div className={styles.stat}>
          <div className={styles.statLabel}>Organisations</div>
          <div className={styles.statValue}>{orgs.length}</div>
          <div className={styles.statNote}>
            {count("active")} active, {count("trial")} on trial, {count("suspended")} suspended
          </div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>People</div>
          <div className={styles.statValue}>{people.length}</div>
          <div className={styles.statNote}>{thisWeek} active this week</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>Active today</div>
          <div className={styles.statValue}>
            {activeToday} of {orgs.length}
          </div>
          <div className={styles.statNote}>Used in the last 24 hours</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>Subscriptions</div>
          <div className={styles.statValue}>£{monthly.toFixed(2)}</div>
          <div className={styles.statNote}>A month, from {plural(paying.length, "organisation", "organisations")}</div>
        </div>
      </section>

      <div className={styles.split}>
        <section className={styles.card} aria-labelledby="attention-h" id="attention">
          <div className={styles.cardHead}>
            <h2 id="attention-h" className={styles.cardTitle}>Needs attention</h2>
            {attention.length > 0 && <span className={styles.muted}>Most urgent first</span>}
          </div>
          {attention.length === 0 ? (
            <p className={styles.empty}>All clear. No renewals, trials or locked people need you.</p>
          ) : (
            <ul className={styles.attention}>
              {attention.map((a) => (
                <li key={a.key}>
                  <span className={styles.attentionTag}>
                    <span className={TAG_CLASS[a.tone]}>{a.tag}</span>
                  </span>
                  <span className={styles.attentionText}>
                    <strong>{a.title}</strong>
                    <span className={styles.sub}>{a.detail}</span>
                  </span>
                  <Link href={a.href} className={styles.linkButton}>
                    {a.action}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className={styles.stack}>
        <section className={styles.card} aria-labelledby="quick-h">
          <div className={styles.cardHead}>
            <h2 id="quick-h" className={styles.cardTitle}>Quick actions</h2>
          </div>
          <ul className={styles.quick}>
            {QUICK.map(({ href, title, note, icon: Icon }) => (
              <li key={href}>
                <Link href={href} className={styles.quickLink}>
                  <span className={styles.quickIcon}>
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <span className={styles.attentionText}>
                    <strong>{title}</strong>
                    <span className={styles.sub}>{note}</span>
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.card} aria-labelledby="health-h">
          <div className={styles.cardHead}>
            <h2 id="health-h" className={styles.cardTitle}>Kayd services</h2>
            <span className={styles.muted}>Checked just now</span>
          </div>
          <ul className={styles.health}>
            {services.map((s) => (
              <li key={s.name}>
                <span>{s.name}</span>
                <span className={s.ok ? styles.healthOk : styles.healthBad}>{s.ok ? "Working" : "Not answering"}</span>
              </li>
            ))}
          </ul>
        </section>
        </div>
      </div>

      <section className={styles.card} aria-labelledby="latest-h">
        <div className={styles.cardHead}>
          <div>
            <h2 id="latest-h" className={styles.cardTitle}>Latest activity</h2>
            <p className={styles.cardNote}>Amounts are hidden here.</p>
          </div>
          <Link href="/console/activity" className={styles.back}>
            View all activity
          </Link>
        </div>
        <ActivityGrid
          rows={activity.map((l) => toActivityRow(l, false))}
          showAmount={false}
          empty="Nothing recorded yet."
        />
      </section>
    </>
  );
}
