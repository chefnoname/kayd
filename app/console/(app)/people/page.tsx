import Link from "next/link";
import { loadPeople } from "@/lib/console/queries";
import { matches } from "@/lib/console/attention";
import { toPersonRow } from "@/lib/console/rows";
import { PeopleGrid } from "@/components/console/grids";
import styles from "../../console.module.css";

export const dynamic = "force-dynamic";

const FILTERS = [
  { value: "", label: "All" },
  { value: "admin", label: "Admins" },
  { value: "locked", label: "Locked" },
] as const;

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: { show?: string; q?: string };
}) {
  const all = await loadPeople();
  const show = FILTERS.some((f) => f.value === searchParams.show) ? searchParams.show ?? "" : "";
  const q = (searchParams.q ?? "").trim();

  const fits = (s: string, p: (typeof all)[number]) =>
    s === "admin" ? p.role === "admin" : s === "locked" ? Boolean(p.lockedAt) : true;
  const count = (s: string) => all.filter((p) => fits(s, p)).length;
  const now = new Date();
  const rows = all
    .filter((p) => fits(show, p) && matches(q, p.name, p.email, p.organisationName))
    .map((p) => toPersonRow(p, now));

  const href = (s: string) => {
    const p = new URLSearchParams();
    if (s) p.set("show", s);
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `/console/people?${qs}` : "/console/people";
  };

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>People</h1>
          <p className={styles.lede}>Every login across all organisations. Open a person to reset their access.</p>
        </div>
      </header>

      <section aria-label="People" className={styles.card}>
        <div className={styles.toolbar}>
          <div className={styles.segments}>
            {FILTERS.map((f) => (
              <Link
                key={f.value}
                href={href(f.value)}
                className={show === f.value ? styles.segmentOn : styles.segment}
                aria-current={show === f.value ? "true" : undefined}
              >
                {f.label}
                <span className={styles.segmentCount}>{count(f.value)}</span>
              </Link>
            ))}
          </div>
          <form method="get" action="/console/people" className={styles.toolbarForm}>
            {show && <input type="hidden" name="show" value={show} />}
            <input
              className={styles.control}
              type="search"
              name="q"
              defaultValue={q}
              aria-label="Filter people"
              placeholder="Filter by name, email or organisation"
            />
          </form>
        </div>
        <PeopleGrid rows={rows} showOrganisation />
      </section>
    </>
  );
}
