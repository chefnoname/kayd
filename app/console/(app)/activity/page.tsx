import Link from "next/link";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase-admin";
import { amountGrantUntil, getConsoleStaff } from "@/lib/console/server";
import { loadActivity, parseActivityFilters } from "@/lib/console/queries";
import { ACTIVITY_TYPES } from "@/lib/console/activity";
import { formatDateTime } from "@/lib/console/format";
import { BreakGlass } from "@/components/console/BreakGlass";
import { ActivityGrid } from "@/components/console/grids";
import { toActivityRow } from "@/lib/console/rows";
import { Button } from "@/components/ui/button";
import styles from "../../console.module.css";

export const dynamic = "force-dynamic";

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const staff = await getConsoleStaff();
  if (!staff) redirect("/console/login?denied=1");

  const filters = parseActivityFilters(searchParams);
  const admin = createAdminClient();

  const [{ data: orgs }, { data: people }, grantUntil] = await Promise.all([
    admin.from("organisations").select("id, name").order("name"),
    filters.org
      ? admin.from("staff_users").select("id, name").eq("organisation_id", filters.org).order("name")
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    filters.org ? amountGrantUntil(staff.id, filters.org) : Promise.resolve(null),
  ]);

  const showAmounts = Boolean(grantUntil);
  const lines = await loadActivity(filters, showAmounts);
  const org = (orgs ?? []).find((o) => o.id === filters.org);

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
  const typeHref = (type: string) => {
    const p = new URLSearchParams(qs);
    if (type) p.set("type", type);
    else p.delete("type");
    return `/console/activity${p.toString() ? `?${p}` : ""}`;
  };
  const exportHref = `/api/console/activity/export${qs.toString() ? `?${qs}` : ""}`;

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Activity log</h1>
          <p className={styles.lede}>
            Who did what, and when, across every organisation. The log can&apos;t be edited or deleted.
          </p>
        </div>
        <div className={styles.actions}>
          {org && !showAmounts && <BreakGlass organisationId={org.id} orgName={org.name} />}
          <a href={exportHref} className={styles.linkButton} download>
            Export CSV
          </a>
        </div>
      </header>

      {showAmounts && org ? (
        <div role="status" className={styles.noticeWarn}>
          <strong>Amounts are visible for {org.name}</strong> until {formatDateTime(grantUntil)}. This was logged for Kayd.
        </div>
      ) : (
        <div role="status" className={styles.noticeInfo}>
          Amounts are hidden.{" "}
          {org
            ? "Use Show amounts and give a reason to see them for 15 minutes."
            : "Pick one organisation to be able to show amounts."}
        </div>
      )}

      <nav aria-label="Kind of activity" className={styles.chips}>
        {[{ value: "", label: "Everything" }, ...ACTIVITY_TYPES].map((t) => (
          <Link
            key={t.value}
            href={typeHref(t.value)}
            className={(filters.type ?? "") === t.value ? styles.chipOn : styles.chip}
            aria-current={(filters.type ?? "") === t.value ? "true" : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <form method="get" action="/console/activity" className={`${styles.card} ${styles.filters}`}>
        <label className={styles.field}>
          Organisation
          <select name="org" defaultValue={filters.org ?? ""} className={styles.control}>
            <option value="">All organisations</option>
            {(orgs ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Person
          <select
            name="person"
            defaultValue={filters.person ?? ""}
            className={styles.control}
            disabled={!filters.org}
          >
            <option value="">{filters.org ? "Everyone" : "Pick an organisation first"}</option>
            {(people ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {filters.type && <input type="hidden" name="type" value={filters.type} />}
        <label className={styles.field}>
          From
          <input type="date" name="from" defaultValue={filters.from ?? ""} className={styles.control} />
        </label>
        <label className={styles.field}>
          To
          <input type="date" name="to" defaultValue={filters.to ?? ""} className={styles.control} />
        </label>
        <Button type="submit">Apply</Button>
        {qs.toString() && (
          <Link href="/console/activity" className={styles.back}>
            Clear
          </Link>
        )}
      </form>

      <section className={styles.card} aria-label="Activity">
        <ActivityGrid
          rows={lines.map((l) => toActivityRow(l, showAmounts))}
          showOrganisation={!filters.org}
        />
      </section>
      <p className={styles.footnote}>
        The latest {lines.length} entries are loaded. Narrow the filters or export to see older ones.
      </p>
    </>
  );
}
