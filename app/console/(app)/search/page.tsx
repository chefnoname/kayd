import { loadOrganisations, loadPeople } from "@/lib/console/queries";
import { matches } from "@/lib/console/attention";
import { toOrgRow, toPersonRow } from "@/lib/console/rows";
import { getConsoleStaff } from "@/lib/console/server";
import { OrgGrid, PeopleGrid } from "@/components/console/grids";
import styles from "../../console.module.css";

export const dynamic = "force-dynamic";

export default async function SearchPage({ searchParams }: { searchParams: { q?: string } }) {
  const q = (searchParams.q ?? "").trim().slice(0, 100);
  const [orgs, people, me] = q
    ? await Promise.all([loadOrganisations(), loadPeople(), getConsoleStaff()])
    : [[], [], null];
  const now = new Date();
  const orgRows = orgs.filter((o) => matches(q, o.name, o.adminName)).map((o) => toOrgRow(o, now));
  const peopleRows = people
    .filter((p) => matches(q, p.name, p.email))
    .map((p) => toPersonRow(p, now));
  const total = orgRows.length + peopleRows.length;

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Search</h1>
          <p className={styles.lede}>
            {q
              ? `${total} ${total === 1 ? "result" : "results"} for “${q}”.`
              : "Type a name or an email in the box above."}
          </p>
        </div>
      </header>

      {q && (
        <>
          <section aria-labelledby="orgs-h" className={styles.card}>
            <div className={styles.cardHead}>
              <h2 id="orgs-h" className={styles.cardTitle}>Organisations</h2>
              <span className={styles.muted}>{orgRows.length} found</span>
            </div>
            <OrgGrid rows={orgRows} canOpen={me?.isMaster === true} />
          </section>
          <section aria-labelledby="people-h" className={styles.card}>
            <div className={styles.cardHead}>
              <h2 id="people-h" className={styles.cardTitle}>People</h2>
              <span className={styles.muted}>{peopleRows.length} found</span>
            </div>
            <PeopleGrid rows={peopleRows} showOrganisation />
          </section>
        </>
      )}
    </>
  );
}
