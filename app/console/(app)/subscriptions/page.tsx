import { loadOrganisations } from "@/lib/console/queries";
import { daysUntil } from "@/lib/console/attention";
import { toSubscriptionRow } from "@/lib/console/rows";
import { SubscriptionGrid } from "@/components/console/grids";
import styles from "../../console.module.css";

export const dynamic = "force-dynamic";

export default async function SubscriptionsPage() {
  const orgs = await loadOrganisations();
  const now = new Date();
  const rows = orgs
    .map((o) => {
      const due = o.status === "trial" ? o.trialEndsOn : o.renewsOn;
      return { ...o, due, inDays: daysUntil(due, now) };
    })
    .sort((a, b) => (a.inDays ?? 1e9) - (b.inDays ?? 1e9));
  const soon = rows.filter((r) => r.inDays !== null && r.inDays <= 14 && r.status !== "suspended");

  return (
    <>
      <header className={styles.header}>
        <div>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>Subscriptions</h1>
          </div>
          <p className={styles.lede}>
            Plans and renewal dates are typed in by hand until billing is connected. Soonest renewal first.
          </p>
        </div>
      </header>

      {soon.length > 0 && (
        <div role="status" className={styles.noticeWarn}>
          <strong>{soon.length} due in the next 14 days:</strong> {soon.map((s) => s.name).join(", ")}.
        </div>
      )}

      <section className={styles.card} aria-label="Subscriptions">
        <SubscriptionGrid rows={rows.map((o) => toSubscriptionRow(o, now))} />
      </section>
    </>
  );
}
