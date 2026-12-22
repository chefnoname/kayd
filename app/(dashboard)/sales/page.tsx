"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase";
import { getOrganisationId } from "@/lib/org";
import { fetchAll } from "@/lib/fetch-all";
import { currentMonth, defaultDateIn, monthRange } from "@/lib/month";
import { formatGBP, formatLongDate, formatUSD } from "@/lib/utils";
import { PageHeader } from "@/components/shared/PageHeader";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { DeleteEntryDialog } from "@/components/shared/DeleteEntryDialog";
import { SkeletonText } from "@/components/shared/Skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { sumMoney } from "@/components/expenses/totals";
import { SaleModal } from "@/components/sales/SaleModal";
import { SaleTable } from "@/components/sales/SaleTable";
import type { Sale } from "@/components/sales/types";
import styles from "@/components/shared/Ledger.module.css";

export default function SalesPage() {
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<{ month: string; sales: Sale[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Sale | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Sale | null>(null);
  // Only the latest request may fill the page (see the Expenses page).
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
    const res = await fetchAll<any>((a, b) =>
      supabase
        .from("sales")
        .select(
          "id, sent_to, amount_gbp, rate, amount_usd, date, notes, created_at"
        )
        .eq("organisation_id", orgId)
        .gte("date", from)
        .lt("date", before)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id")
        .range(a, b)
    );
    if (id !== request.current) return;
    if (res.error) {
      setError(res.error);
      return;
    }
    setData({
      month,
      sales: res.data.map((s) => ({
        ...s,
        rate: Number(s.rate),
        amount_gbp: Number(s.amount_gbp),
        amount_usd: Number(s.amount_usd),
      })),
    });
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = data?.month === month ? data.sales : null;

  async function deleteSale(): Promise<string | null> {
    if (!deleteTarget) return null;
    const orgId = await getOrganisationId();
    const { error: deleteError } = await createClient()
      .from("sales")
      .delete()
      .eq("organisation_id", orgId ?? "")
      .eq("id", deleteTarget.id);
    if (deleteError) return deleteError.message;
    load();
    return null;
  }

  const stats = [
    { label: "Sales", value: shown && String(shown.length) },
    { label: "Pounds out", value: shown && formatGBP(sumMoney(shown.map((s) => s.amount_gbp))) },
    { label: "Dollars in", value: shown && formatUSD(sumMoney(shown.map((s) => s.amount_usd))) },
  ];

  return (
    <div className={styles.page}>
      <PageHeader
        title="Sales Transactions"
        description="Collected pounds sold and sent on, and the dollars that brings in, each at its own rate."
        actions={
          <Button
            onClick={() => {
              setEditTarget(null);
              setModalOpen(true);
            }}
          >
            Add sale
          </Button>
        }
      />

      <div className={styles.toolbar}>
        <MonthPicker month={month} onChange={setMonth} />
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>Sales could not be loaded. {error}</AlertDescription>
        </Alert>
      ) : (
        <>
          <div className={styles.cards}>
            {stats.map((s) => (
              <Card key={s.label}>
                <CardHeader>
                  <CardTitle className={styles.cardLabel}>{s.label}</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className={styles.cardValue}>
                    {s.value ?? <SkeletonText width="7rem" />}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          <SaleTable
            sales={shown ?? []}
            loading={!shown}
            emptyText="No sales this month"
            onEdit={(s) => {
              setEditTarget(s);
              setModalOpen(true);
            }}
            onDelete={setDeleteTarget}
          />
        </>
      )}

      <SaleModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        sale={editTarget}
        defaultDate={defaultDateIn(month)}
        onSaved={(date) => {
          // Follow the sale to its month so it is always visible once saved.
          if (date.slice(0, 7) === month) load();
          else setMonth(date.slice(0, 7));
        }}
      />

      <DeleteEntryDialog
        open={deleteTarget !== null}
        onOpenChange={(v) => {
          if (!v) setDeleteTarget(null);
        }}
        title="Delete sale?"
        description={
          deleteTarget
            ? `${deleteTarget.sent_to}, ${formatLongDate(new Date(deleteTarget.date))}, ${formatGBP(deleteTarget.amount_gbp)}. This can't be undone.`
            : ""
        }
        onConfirm={deleteSale}
      />
    </div>
  );
}
