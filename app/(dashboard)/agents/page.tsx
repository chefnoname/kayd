"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { Columns3, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase";
import { getOrganisationId } from "@/lib/org";
import { PageHeader } from "@/components/shared/PageHeader";
import { CurrencyToggle } from "@/components/shared/CurrencyToggle";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  AgentSearchBar,
  type AgentFilter,
} from "@/components/agents/AgentSearchBar";
import { AgentTableSkeleton } from "@/components/agents/AgentTableSkeleton";
import type { GridRow } from "@/components/agents/AgentGrid";
import { SkeletonText } from "@/components/shared/Skeleton";
import motion from "@/components/shared/motion.module.css";
import { AddAgentModal } from "@/components/agents/AddAgentModal";
import { EditAgentModal } from "@/components/agents/EditAgentModal";
import { AgentDetailModal } from "@/components/agents/AgentDetailModal";
import { CollectionCompanyList } from "@/components/agents/CollectionCompanyList";
import { AddColumnDialog, ManageColumnsDialog } from "@/components/agents/ColumnDialogs";
import { UnsavedChangesBar } from "@/components/agents/UnsavedChangesBar";
import type { Agent } from "@/components/agents/types";
import {
  computeRateProfitLoss,
  latestDepositRateByAgent,
  type DepositRateRow,
} from "@/components/agents/profitLoss";
import { AgentImportQuestions } from "@/components/agents/AgentImportQuestions";
import { importNoteOf } from "@/components/agents/importQuestions";
import {
  buildSavePayload,
  changeCount,
  effectiveColumns,
  effectiveLayout,
  effectiveValues,
  initialTableState,
  saveErrorMessage,
  tableReducer,
  validateTable,
  type Baseline,
  type CellField,
  type CustomColumn,
  type TableLayout,
} from "@/components/agents/agentTableModel";
import { toDateString } from "@/lib/utils";
import { agentPosition } from "@/lib/cash-day";
import { useMoney } from "@/lib/use-money";
import styles from "./agents.module.css";

// AG Grid is only needed here: load it on demand, in the browser only.
const AgentGrid = dynamic(() => import("@/components/agents/AgentGrid"), {
  ssr: false,
  loading: () => <AgentTableSkeleton />,
});

const EMPTY_BASELINE: Baseline = { agents: [], columns: [], layout: null };
const AGENT_COLUMNS =
  "id, code, name, city, import_note, phone, balance_usd, last_agent_deposit, status, collection_company_id, created_at, collection_companies(name)";
const UNSAVED_WARNING = "You have unsaved changes on the Agents table. Leave without saving?";

let newColumnSeq = 0;

export default function AgentsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [orgName, setOrgName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /** Migration 025 applied: custom columns, shared layout and Save are available. */
  const [tableFeatures, setTableFeatures] = useState(false);
  const [table, dispatch] = useReducer(tableReducer, EMPTY_BASELINE, initialTableState);
  const money = useMoney();

  const initialFilter = (searchParams.get("filter") as AgentFilter) || "all";
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AgentFilter>(initialFilter);

  const [addOpen, setAddOpen] = useState(false);
  const [editAgent, setEditAgent] = useState<Agent | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [addColumnOpen, setAddColumnOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [gridReady, setGridReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const today = toDateString();
  // Placeholders only on the first load; a reload keeps the current list on
  // screen until the new one arrives.
  const initialLoading = loading && agents.length === 0;

  const load = useCallback(
    async (opts?: { afterSave?: boolean }) => {
      setLoading(true);
      const supabase = createClient();
      const orgId = await getOrganisationId();
      if (!orgId) {
        setAgents([]);
        dispatch({ type: "load", baseline: EMPTY_BASELINE });
        setLoading(false);
        return;
      }

      const agentsQuery = (withCustom: boolean) =>
        supabase
          .from("agents")
          .select(withCustom ? `${AGENT_COLUMNS}, custom_values` : AGENT_COLUMNS)
          .eq("organisation_id", orgId)
          .order("name", { ascending: true });

      // pl_basis_rate comes with migration 026; without it, use rate_used alone.
      const depositsQuery = (withBasis: boolean) =>
        supabase
          .from("agent_deposits")
          .select(
            withBasis
              ? "agent_id, rate_used, pl_basis_rate, created_at"
              : "agent_id, rate_used, created_at"
          )
          .eq("organisation_id", orgId)
          .order("created_at", { ascending: false })
          .returns<(DepositRateRow & { agent_id: string; created_at: string })[]>();

      const [
        agentsRes,
        { data: rateEntry },
        { data: depositRows },
        { data: snapshotRows },
        { data: org },
        columnsRes,
        layoutRes,
      ] = await Promise.all([
        agentsQuery(true),
        supabase
          .from("rate_entries")
          .select("receive_rate")
          .eq("organisation_id", orgId)
          .eq("date", today)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        depositsQuery(true).then((res) => (res.error ? depositsQuery(false) : res)),
        // Today's stored P/L snapshots (migration 021). If the table is not there
        // yet the query errors and the day change is simply not shown.
        supabase
          .from("agent_pl_snapshots")
          .select("agent_id, change_pl")
          .eq("organisation_id", orgId)
          .eq("business_date", today),
        // For the subject line of the "Email questions" link.
        supabase.from("organisations").select("name").eq("id", orgId).maybeSingle(),
        // Custom columns and the shared layout (migration 025).
        supabase
          .from("agent_custom_columns")
          .select("id, label")
          .eq("organisation_id", orgId)
          .order("created_at", { ascending: true }),
        supabase
          .from("agent_table_layouts")
          .select("column_order, column_widths, hidden_columns")
          .eq("organisation_id", orgId)
          .maybeSingle(),
      ]);

      // Until migration 025 is applied: built-in columns only, nothing to save.
      let agentRows = agentsRes.data as any[] | null;
      let features = !agentsRes.error && !columnsRes.error && !layoutRes.error;
      if (agentsRes.error) {
        const fallback = await agentsQuery(false);
        agentRows = fallback.data as any[] | null;
        features = false;
      }

      setOrgName((org?.name as string | undefined) ?? null);

      const changeToday: Record<string, number | null> = {};
      for (const row of snapshotRows ?? []) {
        changeToday[row.agent_id] = row.change_pl == null ? null : Number(row.change_pl);
      }
      // Rate of each agent's most recent deposit; the Rate P/L is measured from it.
      const lastDepositRate = latestDepositRateByAgent(depositRows ?? []);
      const todayReceiveRate = rateEntry ? Number(rateEntry.receive_rate) : null;

      const mapped: Agent[] = (agentRows ?? []).map((r: any) => {
        const balance = Number(r.balance_usd);
        return {
          id: r.id,
          name: r.name,
          code: r.code ?? null,
          city: r.city ?? null,
          import_note: r.import_note ?? null,
          custom_values:
            r.custom_values && typeof r.custom_values === "object" ? r.custom_values : {},
          phone: r.phone,
          balance_usd: balance,
          last_agent_deposit: r.last_agent_deposit,
          status: r.status,
          collection_company_id: r.collection_company_id,
          collection_company_name: r.collection_companies?.name ?? null,
          created_at: r.created_at,
          // Same formula as the stored daily history (public.agent_rate_pl()).
          profit_loss: computeRateProfitLoss(balance, lastDepositRate[r.id] ?? null, todayReceiveRate),
          pl_change_today: changeToday[r.id] ?? null,
        };
      });

      const layoutRow = features ? (layoutRes.data as any) : null;
      const baseline: Baseline = {
        agents: mapped.map((a) => ({
          id: a.id,
          name: a.name,
          code: a.code,
          city: a.city,
          import_note: a.import_note,
          custom_values: a.custom_values ?? {},
        })),
        columns: features ? ((columnsRes.data ?? []) as CustomColumn[]) : [],
        layout: layoutRow
          ? {
              order: layoutRow.column_order,
              widths: layoutRow.column_widths ?? {},
              hidden: layoutRow.hidden_columns ?? [],
            }
          : null,
      };

      setTableFeatures(features);
      setAgents(mapped);
      // Staged edits survive a reload (e.g. after Add agent); after a save
      // they are what is now stored, so they are dropped.
      dispatch({ type: "load", baseline });
      if (opts?.afterSave) dispatch({ type: "discard" });
      setLoading(false);
    },
    [today]
  );

  useEffect(() => {
    load();
  }, [load]);

  /**
   * What "Save changes" does once the database has the changes: refetch the
   * agents, columns and layout and re-render. To reload the whole browser page
   * instead, replace the body with `window.location.reload();`.
   */
  const refreshAfterSave = useCallback(() => load({ afterSave: true }), [load]);

  // ── Staged changes ──
  const columns = useMemo(() => effectiveColumns(table), [table]);
  const layout = useMemo(() => effectiveLayout(table), [table]);
  const problems = useMemo(() => validateTable(table), [table]);
  const pending = tableFeatures ? changeCount(table.staged) : 0;
  const dirty = pending > 0;

  // Grid rows: stored values with staged edits applied. Rows that did not
  // change keep their identity, so the grid only redraws what changed.
  const rowCache = useRef(new Map<string, { agent: Agent; sig: string; row: GridRow }>());
  const rows = useMemo<GridRow[]>(() => {
    const problemsByAgent: Record<string, Record<string, string>> = {};
    for (const p of problems) {
      if (!p.agentId || !p.field) continue;
      (problemsByAgent[p.agentId] ??= {})[p.field] = p.message;
    }
    const baseById = new Map(table.baseline.agents.map((a) => [a.id, a]));
    const next = new Map<string, { agent: Agent; sig: string; row: GridRow }>();
    const out = agents.map((a) => {
      const base = baseById.get(a.id);
      const v = base
        ? effectiveValues(table, base)
        : { name: a.name, code: a.code, city: a.city, import_note: a.import_note, custom: {} };
      const changed = Object.keys(table.staged.cells[a.id] ?? {});
      const probs = problemsByAgent[a.id] ?? {};
      const sig = JSON.stringify([v, changed, probs]);
      const hit = rowCache.current.get(a.id);
      if (hit && hit.agent === a && hit.sig === sig) {
        next.set(a.id, hit);
        return hit.row;
      }
      const row: GridRow = {
        id: a.id,
        name: v.name,
        code: v.code,
        city: v.city,
        import_note: v.import_note,
        custom: v.custom,
        company: a.collection_company_name ?? null,
        balance_usd: a.balance_usd,
        profit_loss: a.profit_loss ?? null,
        pl_change_today: a.pl_change_today ?? null,
        created_at: a.created_at,
        status: a.status,
        last_agent_deposit: a.last_agent_deposit,
        changed,
        problems: probs,
      };
      next.set(a.id, { agent: a, sig, row });
      return row;
    });
    rowCache.current = next;
    return out;
  }, [agents, table, problems]);

  const onEdit = useCallback((agentId: string, field: CellField, value: string | null) => {
    setSaveError(null);
    dispatch({ type: "edit", agentId, field, value });
  }, []);
  const onResolve = useCallback((agentId: string) => {
    setSaveError(null);
    dispatch({ type: "resolve", agentId });
  }, []);
  const onLayoutChange = useCallback((l: TableLayout) => {
    dispatch({ type: "setLayout", layout: l });
  }, []);
  const agentsById = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const onOpenAgent = useCallback(
    (agentId: string) => {
      const a = agentsById.get(agentId);
      if (!a) return;
      setSelectedAgent(a);
      setDetailOpen(true);
    },
    [agentsById]
  );

  async function save() {
    if (saving) return;
    if (problems.length) {
      setSaveError(problems[0].message);
      return;
    }
    setSaving(true);
    setSaveError(null);
    const supabase = createClient();
    const { error } = await supabase.rpc("save_agents_table", { p: buildSavePayload(table) });
    if (error) {
      // Nothing was saved (the function is all or nothing); keep the changes.
      setSaveError(saveErrorMessage(error));
      setSaving(false);
      return;
    }
    await refreshAfterSave();
    setSaving(false);
    setSavedNotice(true);
  }

  useEffect(() => {
    if (!savedNotice) return;
    const t = window.setTimeout(() => setSavedNotice(false), 3000);
    return () => window.clearTimeout(t);
  }, [savedNotice]);

  // Warn before closing the tab or following an in-app link with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      if (!window.confirm(UNSAVED_WARNING)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  const totalOutstanding = useMemo(
    () =>
      agents
        .filter((a) => a.status === "active")
        .reduce((sum, a) => sum + a.balance_usd, 0),
    [agents]
  );

  const outstanding = agentPosition(totalOutstanding);

  const settledTodayCount = useMemo(
    () => agents.filter((a) => a.last_agent_deposit === today).length,
    [agents, today]
  );

  const hasQuestions = useMemo(() => rows.some((r) => importNoteOf(r) !== null), [rows]);

  async function handleDeleteAgent(agentId: string) {
    const supabase = createClient();

    const { error } = await supabase
      .from("agents")
      .delete()
      .eq("id", agentId);

    if (error) {
      alert(`Failed to delete agent: ${error.message}`);
      return;
    }
    setDetailOpen(false);
    setSelectedAgent(null);
    load();
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Agents"
        titleAside={<CurrencyToggle />}
        description="View, manage and settle balances across your agent network."
        actions={
          <div className={styles.headerMeta}>
            <span className={styles.metaPill}>
              <span>Total agents</span>
              <span className={styles.metaValue}>
                {initialLoading ? <SkeletonText inline width="1.5ch" /> : agents.length}
              </span>
            </span>
            <span className={styles.metaPill}>
              <span>{outstanding.inCredit ? "In credit" : "Outstanding"}</span>
              <span className={styles.metaValue}>
                {initialLoading ? (
                  <SkeletonText inline width="5rem" />
                ) : (
                  money.format(outstanding.amount, "USD")
                )}
              </span>
            </span>
            {!initialLoading && (
              <AgentImportQuestions agents={rows} orgName={orgName} />
            )}
            <Button onClick={() => setAddOpen(true)}>Add Agent</Button>
          </div>
        }
      />

      <div className={styles.summaryGrid}>
        <Card>
          <CardHeader>
            <CardTitle className={styles.summaryLabel}>
              {outstanding.inCredit ? "Agents in credit" : "Total Outstanding"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className={styles.summaryValue}>
              {initialLoading ? (
                <SkeletonText width="9rem" />
              ) : (
                money.format(outstanding.amount, "USD")
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className={styles.summaryLabel}>
              Agents Settled Today
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className={styles.summaryValue}>
              {initialLoading ? <SkeletonText width="2ch" /> : settledTodayCount}
            </div>
          </CardContent>
        </Card>
      </div>

      <AgentSearchBar
        query={query}
        filter={filter}
        onQueryChange={setQuery}
        onFilterChange={setFilter}
      />

      {!initialLoading && agents.length > 0 && tableFeatures && (
        <div className={styles.tableToolbar}>
          <p className={styles.editHint}>
            {hasQuestions && "Double-click a code, name or city to edit it, then press Save changes."}
          </p>
          <div className={styles.toolbarActions}>
            <Button variant="outline" size="sm" onClick={() => setManageOpen(true)}>
              <Columns3 size={15} aria-hidden />
              Manage columns
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAddColumnOpen(true)}>
              <Plus size={15} aria-hidden />
              Add column
            </Button>
          </div>
        </div>
      )}

      {initialLoading ? (
        <AgentTableSkeleton />
      ) : agents.length === 0 ? (
        <div className={styles.empty}>
          <p>No agents yet</p>
          <Button onClick={() => setAddOpen(true)}>Add Agent</Button>
        </div>
      ) : (
        <div className={motion.fade}>
          {!gridReady && <AgentTableSkeleton />}
          <div className={gridReady ? undefined : styles.gridLoading}>
            <AgentGrid
              rows={rows}
              columns={columns}
              layout={layout}
              editable={tableFeatures}
              query={query}
              filter={filter}
              today={today}
              onEdit={onEdit}
              onResolve={onResolve}
              onLayoutChange={onLayoutChange}
              onOpenAgent={onOpenAgent}
              onReady={() => setGridReady(true)}
            />
          </div>
        </div>
      )}

      {tableFeatures && (
        <UnsavedChangesBar
          count={pending}
          problems={problems}
          error={saveError}
          saving={saving}
          onSave={save}
          onDiscard={() => {
            setSaveError(null);
            dispatch({ type: "discard" });
          }}
        />
      )}
      <div className={styles.srOnly} role="status" aria-live="polite">
        {savedNotice ? "Changes saved." : ""}
      </div>
      {savedNotice && (
        <div className={styles.savedToast} aria-hidden>
          Changes saved
        </div>
      )}

      <CollectionCompanyList />

      <AddColumnDialog
        open={addColumnOpen}
        onOpenChange={setAddColumnOpen}
        columns={columns}
        onAdd={(label) => {
          newColumnSeq += 1;
          dispatch({ type: "addColumn", column: { id: `new-${Date.now()}-${newColumnSeq}`, label } });
        }}
      />
      <ManageColumnsDialog
        open={manageOpen}
        onOpenChange={setManageOpen}
        columns={columns}
        layout={layout}
        onLayoutChange={onLayoutChange}
        onRename={(id, label) => dispatch({ type: "renameColumn", id, label })}
        onDelete={(id) => dispatch({ type: "deleteColumn", id })}
        canEditColumns={tableFeatures}
      />
      <AddAgentModal
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={load}
        customColumns={tableFeatures ? table.baseline.columns : []}
      />
      <EditAgentModal
        agent={editAgent}
        open={!!editAgent}
        onOpenChange={(o) => {
          if (!o) setEditAgent(null);
        }}
        onSaved={load}
        customColumns={tableFeatures ? table.baseline.columns : []}
      />
      <AgentDetailModal
        agent={selectedAgent}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        customColumns={table.baseline.columns}
        onSettle={() => {
          if (selectedAgent) {
            router.push(`/agent-deposits?agentId=${selectedAgent.id}`);
          }
        }}
        onEdit={() => {
          if (selectedAgent) {
            setDetailOpen(false);
            setEditAgent(selectedAgent);
          }
        }}
        onDelete={() => {
          if (selectedAgent) handleDeleteAgent(selectedAgent.id);
        }}
      />
    </div>
  );
}
