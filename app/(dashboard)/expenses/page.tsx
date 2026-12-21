"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase";
import { getOrganisationId } from "@/lib/org";
import { fetchAll } from "@/lib/fetch-all";
import { currentMonth, defaultDateIn, monthRange } from "@/lib/month";
import { formatGBP } from "@/lib/utils";
import { PageHeader } from "@/components/shared/PageHeader";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { DeleteEntryDialog } from "@/components/shared/DeleteEntryDialog";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ExpenseModal } from "@/components/expenses/ExpenseModal";
import { ExpenseTable } from "@/components/expenses/ExpenseTable";
import { MonthSummary } from "@/components/expenses/MonthSummary";
import { monthTotals, sumMoney } from "@/components/expenses/totals";
import type { Expense } from "@/components/expenses/types";
import styles from "@/components/shared/Ledger.module.css";

interface MonthData {
  month: string;
  expenses: Expense[];
  agentDepositsGbp: number;
  payoutsGbp: number;
}

export default function ExpensesPage() {
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<MonthData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Expense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  // Only the latest request may fill the page, so quick month changes can't
  // leave one month's figures under another month's name.
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    setError(null);
    const supabase = createClient();
    const orgId = await getOrganisationId();
    if (!orgId) {
      if (id === request.current) setError("Your account is not attached to an organisation.");
      return;
    }
    const { from, before } = monthRange(month);
    const [expenses, deposits, payouts] = await Promise.all([
      fetchAll<any>((a, b) =>
        supabase
          .from("expenses")
          .select("id, direction, category, description, amount_gbp, date, created_at")
          .eq("organisation_id", orgId)
          .gte("date", from)
          .lt("date", before)
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
          .order("id")
          .range(a, b)
      ),
      fetchAll<any>((a, b) =>
        supabase
          .from("agent_deposits")
          .select("amount_received_gbp")
          .eq("organisation_id", orgId)
          .gte("date", from)
          .lt("date", before)
          .order("id")
          .range(a, b)
      ),
      fetchAll<any>((a, b) =>
        supabase
          .from("payouts")
          .select("amount_gbp")
          .eq("organisation_id", orgId)
          .gte("date", from)
          .lt("date", before)
          .order("id")
          .range(a, b)
      ),
    ]);
    if (id !== request.current) return;
    const failed = expenses.error ?? deposits.error ?? payouts.error;
    if (failed) {
      setError(failed);
      return;
    }
    setData({
      month,
      expenses: expenses.data.map((e) => ({ ...e, amount_gbp: Number(e.amount_gbp) })),
      agentDepositsGbp: sumMoney(deposits.data.map((d) => Number(d.amount_received_gbp))),
      payoutsGbp: sumMoney(payouts.data.map((p) => Number(p.amount_gbp))),
    });
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = data?.month === month ? data : null;
  const totals = useMemo(
    () => (shown ? monthTotals(shown.expenses, shown.agentDepositsGbp, shown.payoutsGbp) : null),
    [shown]
  );

  async function deleteEntry(): Promise<string | null> {
    if (!deleteTarget) return null;
    const orgId = await getOrganisationId();
    const { error: deleteError } = await createClient()
      .from("expenses")
      .delete()
      .eq("organisation_id", orgId ?? "")
      .eq("id", deleteTarget.id);
    if (deleteError) return deleteError.message;
    load();
    return null;
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Expenses"
        description="Money coming in and going out each month, in pounds."
        actions={
          <Button
            onClick={() => {
              setEditTarget(null);
              setModalOpen(true);
            }}
          >
            Add entry
          </Button>
        }
      />

      <div className={styles.toolbar}>
        <MonthPicker month={month} onChange={setMonth} />
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>Expenses could not be loaded. {error}</AlertDescription>
        </Alert>
      ) : (
        <>
          <MonthSummary totals={totals} />
          <ExpenseTable
            expenses={shown?.expenses ?? []}
            loading={!shown}
            onEdit={(e) => {
              setEditTarget(e);
              setModalOpen(true);
            }}
            onDelete={setDeleteTarget}
          />
        </>
      )}

      <ExpenseModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        expense={editTarget}
        defaultDate={defaultDateIn(month)}
        onSaved={(date) => {
          // Follow the entry to its month so it is always visible once saved.
          if (date.slice(0, 7) === month) load();
          else setMonth(date.slice(0, 7));
        }}
      />

      <DeleteEntryDialog
        open={deleteTarget !== null}
        onOpenChange={(v) => {
          if (!v) setDeleteTarget(null);
        }}
        title="Delete entry?"
        description={
          deleteTarget
            ? `${deleteTarget.category}, ${formatGBP(deleteTarget.amount_gbp)}. This can't be undone.`
            : ""
        }
        onConfirm={deleteEntry}
      />
    </div>
  );
}
