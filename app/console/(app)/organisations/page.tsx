import Link from "next/link";
import { loadOrganisations } from "@/lib/console/queries";
import { matches } from "@/lib/console/attention";
import { toOrgRow } from "@/lib/console/rows";
import { getConsoleStaff } from "@/lib/console/server";
import { OrgGrid } from "@/components/console/grids";
import { AddOrganisation } from "@/components/console/OrgForms";
import styles from "../../console.module.css";

export const dynamic = "force-dynamic";

const FILTERS = [
  { value: "", label: "All" },
  { value: "active", label: "Active" },
  { value: "trial", label: "Trial" },
  { value: "suspended", label: "Suspended" },
] as const;

export default async function OrganisationsPage({
  searchParams,
}: {
  searchParams: { status?: string; q?: string };
}) {
  const [all, me] = await Promise.all([loadOrganisations(), getConsoleStaff()]);
  const status = FILTERS.some((f) => f.value === searchParams.status) ? searchParams.status ?? "" : "";
  const q = (searchParams.q ?? "").trim();

  const count = (s: string) => (s ? all.filter((o) => o.status === s).length : all.length);
  const now = new Date();
  // Whatever needs attention first, then by name.
  const rank = { bad: 0, warn: 1, info: 2, ok: 3 } as const;
  const rows = all
    .filter((o) => (!status || o.status === status) && matches(q, o.name, o.adminName))
    .map((o) => toOrgRow(o, now))
    .sort((a, b) => rank[a.healthTone] - rank[b.healthTone] || a.name.localeCompare(b.name));

  const href = (s: string) => {
    const p = new URLSearchParams();
    if (s) p.set("status", s);
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `/console/organisations?${qs}` : "/console/organisations";
  };

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Organisations</h1>
          <p className={styles.lede}>Every client business using Kayd. Whatever needs attention comes first.</p>
        </div>
        <div className={styles.actions}>
          <AddOrganisation />
        </div>
      </header>

      <section aria-label="Organisations" className={styles.card}>
        <div className={styles.toolbar}>
          <div className={styles.segments}>
            {FILTERS.map((f) => (
              <Link
                key={f.value}
                href={href(f.value)}
                className={status === f.value ? styles.segmentOn : styles.segment}
                aria-current={status === f.value ? "true" : undefined}
              >
                {f.label}
                <span className={styles.segmentCount}>{count(f.value)}</span>
              </Link>
            ))}
          </div>
          <form method="get" action="/console/organisations" className={styles.toolbarForm}>
            {status && <input type="hidden" name="status" value={status} />}
            <input
              className={styles.control}
              type="search"
              name="q"
              defaultValue={q}
              aria-label="Filter organisations"
              placeholder="Filter by name or admin"
            />
          </form>
        </div>
        <OrgGrid rows={rows} canOpen={me?.isMaster === true} />
      </section>
      <p className={styles.footnote}>
        Opening an account lets you see and change it as its admin, for up to 8 hours. Every opening is logged.
      </p>
    </>
  );
}
