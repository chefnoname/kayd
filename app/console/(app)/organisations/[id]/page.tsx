import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase-admin";
import { latest, loadLastActiveMany } from "@/lib/last-active";
import { loadAccessLog } from "@/lib/console/queries";
import { ACCESS_ACTION_LABEL } from "@/lib/console/activity";
import { dueDay } from "@/lib/console/attention";
import { dueLine, toPersonRow } from "@/lib/console/rows";
import { formatDate, formatDateTime } from "@/lib/console/format";
import { OrgStatusPill } from "@/components/console/StatusPill";
import { getConsoleStaff } from "@/lib/console/server";
import { OrgActions } from "@/components/console/OrgActions";
import { SubscriptionEditor } from "@/components/console/SubscriptionEditor";
import { PeopleGrid } from "@/components/console/grids";
import { InvitePerson, PageSwitches } from "@/components/console/OrgForms";
import { cleanHiddenPages } from "@/lib/pages";
import styles from "../../../console.module.css";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OrganisationPage({ params }: { params: { id: string } }) {
  if (!UUID.test(params.id)) notFound();
  const admin = createAdminClient();

  const [{ data: org }, { data: people }, { data: offices }, access, me] = await Promise.all([
    admin
      .from("organisations")
      .select(
        "id, name, status, created_at, suspended_at, suspended_reason, renews_on, trial_ends_on, plan, price_gbp_monthly"
      )
      .eq("id", params.id)
      .maybeSingle(),
    admin
      .from("staff_users")
      .select("id, name, email, role, locked_at, locked_reason")
      .eq("organisation_id", params.id)
      .order("role")
      .order("name"),
    admin.from("regional_offices").select("id, name").eq("organisation_id", params.id).order("name"),
    loadAccessLog(params.id, 20),
    getConsoleStaff(),
  ]);
  if (!org) notFound();

  // Read on its own so the page still opens before migration 033 has been run.
  const pages = await admin.from("organisations").select("hidden_pages").eq("id", params.id).maybeSingle();
  const pagesReady = !pages.error;
  const hiddenPages = cleanHiddenPages((pages.data as { hidden_pages?: unknown } | null)?.hidden_pages);

  const members = people ?? [];
  const adminPerson = members.find((p) => p.role === "admin");
  const lastActive = await loadLastActiveMany(admin, members.map((p) => p.id));
  const lastActivity = latest(members.map((p) => lastActive(p.id)));
  const suspended = org.status === "suspended";
  const status = (org.status ?? "active") as "active" | "trial" | "suspended";
  const price = org.price_gbp_monthly === null ? null : Number(org.price_gbp_monthly);
  const plan = { status, trialEndsOn: org.trial_ends_on, renewsOn: org.renews_on };
  const admins = members.filter((m) => m.role === "admin").length;
  const now = new Date();

  const rows = members.map((p) =>
    toPersonRow(
      {
        id: p.id,
        name: p.name,
        email: p.email,
        role: p.role,
        organisationId: org.id,
        organisationName: org.name,
        lockedAt: p.locked_at,
        lockedReason: p.locked_reason,
        lastActive: lastActive(p.id),
      },
      now
    )
  );

  return (
    <>
      <nav aria-label="Breadcrumb" className={styles.crumbs}>
        <Link href="/console/organisations">Organisations</Link>
        <span aria-hidden="true">›</span>
        <span>{org.name}</span>
      </nav>
      <header className={styles.header}>
        <div>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{org.name}</h1>
            <OrgStatusPill status={status} />
          </div>
          <p className={styles.lede}>
            Client since {formatDate(org.created_at)}. Admin: {adminPerson?.name ?? "none"}.
          </p>
        </div>
        <div className={styles.actions}>
          <Link href={`/console/activity?org=${org.id}`} className={styles.linkButton}>
            View activity
          </Link>
          <OrgActions
            part="open"
            organisationId={org.id}
            name={org.name}
            suspended={suspended}
            people={members.length}
            canOpen={me?.isMaster === true}
          />
        </div>
      </header>

      {suspended && (
        <div role="status" className={styles.noticeBad}>
          <strong>Suspended {formatDateTime(org.suspended_at)}.</strong> Reason: {org.suspended_reason ?? "None given"}.
          No one in this organisation can sign in until it is reactivated.
        </div>
      )}

      <section aria-label="Summary" className={styles.stats}>
        <div className={styles.stat}>
          <div className={styles.statLabel}>People</div>
          <div className={styles.statValue}>{members.length}</div>
          <div className={styles.statNote}>
            {admins} admin, {members.length - admins} staff
          </div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>Locations</div>
          <div className={styles.statValue}>{offices?.length ?? 0}</div>
          <div className={styles.statNote}>{(offices ?? []).map((o) => o.name).join(", ") || "None yet"}</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>Last active</div>
          <div className={styles.statValue}>{lastActivity ? formatDate(lastActivity).slice(0, -5) : "Never"}</div>
          <div className={styles.statNote}>{lastActivity ? formatDateTime(lastActivity) : "No one has signed in"}</div>
        </div>
      </section>

      <div className={styles.split}>
        <div className={styles.stack}>
          <section className={styles.card} aria-labelledby="people-h">
            <div className={styles.cardHead}>
              <h2 id="people-h" className={styles.cardTitle}>People</h2>
              {suspended ? (
                <span className={styles.muted}>Open a person to reset access</span>
              ) : (
                <InvitePerson organisationId={org.id} orgName={org.name} />
              )}
            </div>
            <PeopleGrid rows={rows} showOrganisation={false} empty="No people yet." />
          </section>

          <section className={styles.card} aria-labelledby="access-h">
            <div className={styles.cardHead}>
              <div>
                <h2 id="access-h" className={styles.cardTitle}>Kayd access</h2>
                <p className={styles.cardNote}>Kept for Kayd only. Clients can&apos;t see it.</p>
              </div>
            </div>
            <div className={styles.cardBody}>
              {access.length === 0 ? (
                <p className={styles.muted}>Kayd has not accessed this organisation yet.</p>
              ) : (
                <ul className={styles.list}>
                  {access.map((a) => (
                    <li key={a.id}>
                      <span>
                        <strong>{a.staffName}</strong> {(ACCESS_ACTION_LABEL[a.action] ?? a.action).toLowerCase()}
                        {a.targetName ? `: ${a.targetName}` : ""}
                        {a.reason && <div className={styles.sub}>Reason: {a.reason}</div>}
                      </span>
                      <span className={styles.when}>{formatDateTime(a.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        <div className={styles.stack}>
          <section className={styles.card} aria-labelledby="sub-h">
            <div className={styles.cardHead}>
              <h2 id="sub-h" className={styles.cardTitle}>Subscription</h2>
              <SubscriptionEditor
                value={{
                  organisationId: org.id,
                  name: org.name,
                  status,
                  plan: org.plan,
                  priceGbpMonthly: price,
                  renewsOn: org.renews_on,
                  trialEndsOn: org.trial_ends_on,
                }}
              />
            </div>
            <div className={styles.cardBody}>
              <dl className={styles.dl}>
                <dt>Plan</dt>
                <dd>{org.plan ?? "Not set"}</dd>
                <dt>Price</dt>
                <dd>{price !== null ? `£${price.toFixed(2)} a month` : "Not set"}</dd>
                <dt>{status === "trial" ? "Trial ends" : "Renews"}</dt>
                <dd>{dueDay(plan) ? formatDate(dueDay(plan)) : "Not set"}</dd>
              </dl>
              {!dueLine(plan) && <p className={styles.cardNote}>Dates are typed in by hand until billing is connected.</p>}
            </div>
          </section>

          <section className={styles.card} aria-labelledby="pages-h">
            <div className={styles.cardHead}>
              <div>
                <h2 id="pages-h" className={styles.cardTitle}>Pages</h2>
                <p className={styles.cardNote}>Switch off pages this client doesn&apos;t use.</p>
              </div>
            </div>
            {pagesReady ? (
              <PageSwitches organisationId={org.id} hidden={hiddenPages} />
            ) : (
              <p className={styles.empty}>Needs the database update (033) before pages can be switched.</p>
            )}
          </section>

          <section className={styles.danger} aria-labelledby="danger-h">
            <h2 id="danger-h" className={styles.dangerTitle}>{suspended ? "Suspended" : "Danger zone"}</h2>
            <p className={styles.dangerText}>
              {suspended
                ? "Reactivating lets everyone in this organisation sign in again."
                : `Suspending signs out ${members.length === 1 ? "the 1 person" : `all ${members.length} people`} until you reactivate. Their data is kept.`}
            </p>
            <div className={styles.actions}>
              <OrgActions
                part="status"
                organisationId={org.id}
                name={org.name}
                suspended={suspended}
                people={members.length}
                canOpen={false}
              />
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
