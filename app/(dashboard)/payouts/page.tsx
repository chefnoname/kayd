"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase";
import { getOrganisationId } from "@/lib/org";
import { fetchAll } from "@/lib/fetch-all";
import { currentMonth, defaultDateIn, monthRange } from "@/lib/month";
import { formatGBP, formatUSD } from "@/lib/utils";
import { PageHeader } from "@/components/shared/PageHeader";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { DeleteEntryDialog } from "@/components/shared/DeleteEntryDialog";
import { SkeletonText } from "@/components/shared/Skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { sumMoney } from "@/components/expenses/totals";
import { PayoutModal } from "@/components/payouts/PayoutModal";
import { PayoutTable } from "@/components/payouts/PayoutTable";
import { searchPayouts } from "@/components/payouts/payoutMath";
import type { Payout } from "@/components/payouts/types";
import styles from "@/components/shared/Ledger.module.css";

export default function PayoutsPage() {
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<{ month: string; payouts: Payout[] } | null>(null);
  const [locations, setLocations] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Payout | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Payout | null>(null);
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
        .from("payouts")
        .select(
          "id, reference, customer_name, location, amount, currency, rate, amount_gbp, amount_usd, date, notes, created_at"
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
      payouts: res.data.map((p) => ({
        ...p,
        amount: Number(p.amount),
        rate: Number(p.rate),
        amount_gbp: Number(p.amount_gbp),
        amount_usd: Number(p.amount_usd),
      })),
    });
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    (async () => {
      const orgId = await getOrganisationId();
      if (!orgId) return;
      const { data: offices } = await createClient()
        .from("regional_offices")
        .select("name")
        .eq("organisation_id", orgId)
        .order("name");
      setLocations((offices ?? []).map((o: any) => o.name));
    })();
  }, []);

  const shown = data?.month === month ? data.payouts : null;
  const filtered = useMemo(() => searchPayouts(shown ?? [], query), [shown, query]);

  async function deletePayout(): Promise<string | null> {
    if (!deleteTarget) return null;
    const orgId = await getOrganisationId();
    const { error: deleteError } = await createClient()
      .from("payouts")
      .delete()
      .eq("organisation_id", orgId ?? "")
      .eq("id", deleteTarget.id);
    if (deleteError) return deleteError.message;
    load();
    return null;
  }

  const stats = [
    { label: "Payouts", value: shown && String(shown.length) },
    { label: "Pounds out", value: shown && formatGBP(sumMoney(shown.map((p) => p.amount_gbp))) },
    { label: "Dollars in", value: shown && formatUSD(sumMoney(shown.map((p) => p.amount_usd))) },
  ];

  return (
    <div className={styles.page}>
      <PageHeader
        title="Payouts"
        description="Pounds paid out to customers and the dollars that brings in, each at the rate your office set."
        actions={
          <Button
            onClick={() => {
              setEditTarget(null);
              setModalOpen(true);
            }}
          >
            Add payout
          </Button>
        }
      />

      <div className={styles.toolbar}>
        <MonthPicker month={month} onChange={setMonth} />
        <Input
          className={styles.search}
          type="search"
          aria-label="Search this month's payouts"
          placeholder="Search reference, name or location"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>Payouts could not be loaded. {error}</AlertDescription>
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
          <PayoutTable
            payouts={filtered}
            loading={!shown}
            emptyText={query.trim() ? "No payouts match your search" : "No payouts this month"}
            onEdit={(p) => {
              setEditTarget(p);
              setModalOpen(true);
            }}
            onDelete={setDeleteTarget}
          />
        </>
      )}

      <PayoutModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        payout={editTarget}
        defaultDate={defaultDateIn(month)}
        locations={locations}
        onSaved={(date) => {
          // Follow the payout to its month so it is always visible once saved.
          if (date.slice(0, 7) === month) load();
          else setMonth(date.slice(0, 7));
        }}
      />

      <DeleteEntryDialog
        open={deleteTarget !== null}
        onOpenChange={(v) => {
          if (!v) setDeleteTarget(null);
        }}
        title="Delete payout?"
        description={
          deleteTarget
            ? `${deleteTarget.reference}, ${deleteTarget.customer_name}, ${formatGBP(deleteTarget.amount_gbp)}. This can't be undone.`
            : ""
        }
        onConfirm={deletePayout}
      />
    </div>
  );
}
