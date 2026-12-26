import Link from "next/link";
import { Bell } from "lucide-react";
import { loadOrganisations, loadPeople } from "@/lib/console/queries";
import { buildAttention } from "@/lib/console/attention";
import styles from "@/app/console/console.module.css";

/**
 * How many things need attention, on every console page. Streams in after the
 * page (Suspense in the layout) so it never holds a page up; a failed read
 * simply shows the bell without a count.
 */
export async function ConsoleBell() {
  let count = 0;
  try {
    const [orgs, people] = await Promise.all([loadOrganisations(), loadPeople()]);
    count = buildAttention(orgs, people).length;
  } catch {
    count = 0;
  }
  const label =
    count === 0 ? "Nothing needs attention" : `${count} ${count === 1 ? "thing needs" : "things need"} attention`;
  return (
    <Link href="/console#attention" className={styles.bell} aria-label={label} title={label}>
      <Bell size={18} aria-hidden="true" />
      {count > 0 && (
        <span className={styles.bellCount} aria-hidden="true">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
