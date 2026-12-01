"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
import { AgentTable } from "@/components/agents/AgentTable";
import { AgentTableSkeleton } from "@/components/agents/AgentTableSkeleton";
import { SkeletonText } from "@/components/shared/Skeleton";
import motion from "@/components/shared/motion.module.css";
import { AddAgentModal } from "@/components/agents/AddAgentModal";
import { EditAgentModal } from "@/components/agents/EditAgentModal";
import { AgentDetailModal } from "@/components/agents/AgentDetailModal";
import { CollectionCompanyList } from "@/components/agents/CollectionCompanyList";
import type { Agent } from "@/components/agents/types";
import {
  computeRateProfitLoss,
  latestDepositRateByAgent,
} from "@/components/agents/profitLoss";
import { AgentImportQuestions } from "@/components/agents/AgentImportQuestions";
import { agentMatchesQuery } from "@/lib/agent-search";
import { toDateString } from "@/lib/utils";
import { useMoney } from "@/lib/use-money";
import styles from "./agents.module.css";

export default function AgentsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [orgName, setOrgName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const money = useMoney();

  const initialFilter = (searchParams.get("filter") as AgentFilter) || "all";
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AgentFilter>(initialFilter);
  const [sortField, setSortField] = useState<"created_at" | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [addOpen, setAddOpen] = useState(false);
  const [editAgent, setEditAgent] = useState<Agent | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const today = toDateString();
  // Placeholders only on the first load; a reload keeps the current list on
  // screen until the new one arrives.
  const initialLoading = loading && agents.length === 0;

  const load = useCallback(async () => {
    setLoading(true);
    const supabase = createClient();
    const orgId = await getOrganisationId();
    if (!orgId) {
      setAgents([]);
      setLoading(false);
      return;
    }

    const [
      { data: agentRows },
      { data: rateEntry },
      { data: depositRows },
      { data: snapshotRows },
      { data: org },
    ] = await Promise.all([
      supabase
        .from("agents")
        .select(
          "id, code, name, city, import_note, phone, balance_usd, last_agent_deposit, status, collection_company_id, created_at, collection_companies(name)"
        )
        .eq("organisation_id", orgId)
        .order("name", { ascending: true }),
      supabase
        .from("rate_entries")
        .select("receive_rate")
        .eq("organisation_id", orgId)
        .eq("date", today)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("agent_deposits")
        .select("agent_id, rate_used, created_at")
        .eq("organisation_id", orgId)
        .order("created_at", { ascending: false }),
      // Today's stored P/L snapshots (migration 021). If the table is not there
      // yet the query errors and the day change is simply not shown.
      supabase
        .from("agent_pl_snapshots")
        .select("agent_id, change_pl")
        .eq("organisation_id", orgId)
        .eq("business_date", today),
      // For the subject line of the "Email questions" link.
      supabase.from("organisations").select("name").eq("id", orgId).maybeSingle(),
    ]);

    setOrgName((org?.name as string | undefined) ?? null);

    const changeToday: Record<string, number | null> = {};
    for (const row of snapshotRows ?? []) {
      changeToday[row.agent_id] = row.change_pl == null ? null : Number(row.change_pl);
    }

    // Rate of each agent's most recent deposit; the Rate P/L is measured from it.
    const lastDepositRate = latestDepositRateByAgent(depositRows ?? []);

    const todayReceiveRate = rateEntry ? Number(rateEntry.receive_rate) : null;

    setAgents(
      (agentRows ?? []).map((r: any) => {
        const balance = Number(r.balance_usd);
        // Same formula as the stored daily history (public.agent_rate_pl()).
        const profitLoss = computeRateProfitLoss(
          balance,
          lastDepositRate[r.id] ?? null,
          todayReceiveRate
        );

        return {
          id: r.id,
          name: r.name,
          code: r.code ?? null,
          city: r.city ?? null,
          import_note: r.import_note ?? null,
          phone: r.phone,
          balance_usd: balance,
          last_agent_deposit: r.last_agent_deposit,
          status: r.status,
          collection_company_id: r.collection_company_id,
          collection_company_name: r.collection_companies?.name ?? null,
          created_at: r.created_at,
          profit_loss: profitLoss,
          pl_change_today: changeToday[r.id] ?? null,
        };
      })
    );
    setLoading(false);
  }, [today]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    return agents.filter((a) => {
      if (!agentMatchesQuery(a, query)) return false;
      switch (filter) {
        case "in_debt":
          return a.status === "active" && a.balance_usd > 0;
        case "settled_today":
          return a.last_agent_deposit === today;
        case "inactive":
          return a.status === "inactive";
        case "all":
        default:
          return true;
      }
    });
  }, [agents, query, filter, today]);

  const sorted = useMemo(() => {
    if (!sortField) return filtered;
    const copy = [...filtered];
    copy.sort((a, b) => {
      const aVal = new Date(a[sortField]).getTime();
      const bVal = new Date(b[sortField]).getTime();
      return sortDir === "asc" ? aVal - bVal : bVal - aVal;
    });
    return copy;
  }, [filtered, sortField, sortDir]);

  const totalOutstanding = useMemo(
    () =>
      agents
        .filter((a) => a.status === "active")
        .reduce((sum, a) => sum + a.balance_usd, 0),
    [agents]
  );

  const settledTodayCount = useMemo(
    () => agents.filter((a) => a.last_agent_deposit === today).length,
    [agents, today]
  );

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
              <span>Outstanding</span>
              <span className={styles.metaValue}>
                {initialLoading ? (
                  <SkeletonText inline width="5rem" />
                ) : (
                  money.format(totalOutstanding, "USD")
                )}
              </span>
            </span>
            {!initialLoading && (
              <AgentImportQuestions agents={agents} orgName={orgName} />
            )}
            <Button onClick={() => setAddOpen(true)}>Add Agent</Button>
          </div>
        }
      />

      <div className={styles.summaryGrid}>
        <Card>
          <CardHeader>
            <CardTitle className={styles.summaryLabel}>
              Total Outstanding
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className={styles.summaryValue}>
              {initialLoading ? (
                <SkeletonText width="9rem" />
              ) : (
                money.format(totalOutstanding, "USD")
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

      {initialLoading ? (
        <AgentTableSkeleton />
      ) : (
        <div className={motion.fade}>
        <AgentTable
          agents={sorted}
          onRowClick={(agent) => {
            setSelectedAgent(agent);
            setDetailOpen(true);
          }}
          sortField={sortField}
          sortDir={sortDir}
          onSortChange={(field) => {
            if (sortField === field) {
              setSortDir((d) => (d === "asc" ? "desc" : "asc"));
            } else {
              setSortField(field as "created_at");
              setSortDir("desc");
            }
          }}
          onEditAgent={(a) => setEditAgent(a)}
          onAddAgent={() => setAddOpen(true)}
          onDeleteAgent={handleDeleteAgent}
          resetKey={`${query}\u0000${filter}`}
        />
        </div>
      )}

      <CollectionCompanyList />

      <AddAgentModal
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={load}
      />
      <EditAgentModal
        agent={editAgent}
        open={!!editAgent}
        onOpenChange={(o) => {
          if (!o) setEditAgent(null);
        }}
        onSaved={load}
      />
      <AgentDetailModal
        agent={selectedAgent}
        open={detailOpen}
        onOpenChange={setDetailOpen}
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
