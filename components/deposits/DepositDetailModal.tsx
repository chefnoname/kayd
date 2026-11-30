"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogClose,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase";
import { formatUSD } from "@/lib/utils";
import { useMoney } from "@/lib/use-money";
import { buildDepositHistory, type HistoryEntry } from "./history";
import { DepositStatusBadge } from "./DepositStatusBadge";
import type { Deposit, DepositMovement } from "./types";
import { LoadingStatus, SkeletonText } from "@/components/shared/Skeleton";
import motion from "@/components/shared/motion.module.css";
import styles from "./DepositDetailModal.module.css";

interface DepositDetailModalProps {
  deposit: Deposit | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (d: Deposit) => void;
  onRelease: (d: Deposit) => void;
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Plain dates (YYYY-MM-DD) have no time worth showing. */
function formatEntryDate(value: string): string {
  return value.length <= 10 ? formatDate(value) : formatDateTime(value);
}

function entryTitle(e: HistoryEntry): string {
  switch (e.kind) {
    case "deposit":
      return "Deposited";
    case "release":
      return e.releasedTo ? `Released to ${e.releasedTo}` : "Released";
    default:
      return e.change < 0 ? "Amount reduced" : "Amount increased";
  }
}

/** Signed change, e.g. "+£10.00" / "−£10.00", in the display currency. */
function signedMoney(n: number, format: (amount: number) => string): string {
  if (n === 0) return format(0);
  return `${n > 0 ? "+" : "−"}${format(Math.abs(n))}`;
}

type HistoryState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; movements: DepositMovement[] };

async function loadMovements(depositId: string): Promise<DepositMovement[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("individual_deposit_movements")
    .select(
      "id, kind, amount_usd, released_to, note, occurred_at, created_at, created_by, backfilled"
    )
    .eq("deposit_id", depositId)
    .order("occurred_at", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);

  const ids = [
    ...new Set((data ?? []).map((m: any) => m.created_by).filter(Boolean)),
  ] as string[];
  const names: Record<string, string> = {};
  if (ids.length > 0) {
    const { data: staff } = await supabase
      .from("staff_users")
      .select("id, name")
      .in("id", ids);
    for (const s of staff ?? []) {
      if (s.name) names[s.id] = s.name;
    }
  }

  return (data ?? []).map((m: any) => ({
    id: m.id,
    kind: m.kind,
    amount_usd: Number(m.amount_usd),
    released_to: m.released_to,
    note: m.note,
    occurred_at: m.occurred_at,
    created_at: m.created_at,
    created_by_name: m.created_by ? (names[m.created_by] ?? null) : null,
    backfilled: Boolean(m.backfilled),
  }));
}

export function DepositDetailModal({
  deposit,
  open,
  onOpenChange,
  onEdit,
  onRelease,
}: DepositDetailModalProps) {
  const [history, setHistory] = useState<HistoryState>({ status: "loading" });
  const [notesOpen, setNotesOpen] = useState(false);
  const money = useMoney();
  // Deposits are stored in USD; amounts follow the display switch.
  const fmt = (usd: number) => money.format(usd, "USD");

  useEffect(() => {
    if (!open || !deposit) return;
    let cancelled = false;
    setHistory({ status: "loading" });
    loadMovements(deposit.id)
      .then((movements) => {
        if (!cancelled) setHistory({ status: "ready", movements });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setHistory({
            status: "error",
            message: err instanceof Error ? err.message : "Could not load history.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, deposit]);

  if (!deposit) return null;

  const hasNotes = Boolean(deposit.notes && deposit.notes.trim());

  const isHeld = deposit.status === "held";
  const trail =
    history.status === "ready"
      ? buildDepositHistory(deposit, history.movements)
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={styles.content}>
        <DialogHeader>
          <DialogTitle className={styles.title}>
            {deposit.holder_name}
          </DialogTitle>
          <DialogDescription className={styles.subtitle}>
            Deposit received {formatDate(deposit.date_received)}
          </DialogDescription>
        </DialogHeader>

        <div className={styles.body}>
          {/* Remaining balance + status hero */}
          <div className={styles.heroBlock}>
            <span className={styles.label}>Remaining balance</span>
            <div className={styles.hero}>
              <div className={styles.amount}>
                {fmt(deposit.balance_usd)}
              </div>
              <DepositStatusBadge deposit={deposit} />
            </div>
            <span className={styles.heroSub}>
              of {fmt(deposit.amount_usd)} deposited
            </span>
          </div>

          {/* Info grid */}
          <div className={styles.grid}>
            <div className={styles.field}>
              <span className={styles.label}>Location</span>
              <span className={styles.value}>{deposit.location || "—"}</span>
            </div>
            <div className={styles.field}>
              <span className={styles.label}>Recorded by</span>
              <span className={styles.value}>{deposit.recorded_by || "—"}</span>
            </div>
            <div className={styles.field}>
              <span className={styles.label}>Date received</span>
              <span className={styles.value}>
                {formatDate(deposit.date_received)}
              </span>
            </div>
            <div className={styles.field}>
              <span className={styles.label}>Created</span>
              <span className={styles.value}>
                {formatDateTime(deposit.created_at)}
              </span>
            </div>
            {deposit.released_at && (
              <div className={styles.field}>
                <span className={styles.label}>Fully released</span>
                <span className={styles.value}>
                  {formatDateTime(deposit.released_at)}
                </span>
              </div>
            )}
          </div>

          {/* Notes: opened from a button, read-only */}
          <div className={styles.notesBlock}>
            <Dialog open={notesOpen} onOpenChange={setNotesOpen}>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={styles.notesBtn}
                  disabled={!hasNotes}
                >
                  {hasNotes ? "Notes" : "No notes"}
                </Button>
              </DialogTrigger>
              {hasNotes && (
                <DialogContent className={styles.notesDialog}>
                  <DialogHeader>
                    <DialogTitle className={styles.title}>Notes</DialogTitle>
                    <DialogDescription className={styles.subtitle}>
                      {deposit.holder_name}
                    </DialogDescription>
                  </DialogHeader>
                  <p className={styles.notesText}>{deposit.notes}</p>
                  <DialogClose asChild>
                    <Button type="button" variant="outline" size="sm">
                      Close
                    </Button>
                  </DialogClose>
                </DialogContent>
              )}
            </Dialog>
          </div>

          {/* History */}
          <div className={styles.historyBlock}>
            <span className={styles.label}>History</span>
            {history.status === "loading" && (
              <div aria-busy>
                <LoadingStatus label="Loading history" />
                <ol className={styles.history} aria-hidden>
                  {["55%", "45%"].map((w) => (
                    <li key={w} className={styles.entry}>
                      <div className={styles.entryMain}>
                        <span className={styles.entryTitle}>
                          <SkeletonText inline width="9rem" />
                        </span>
                        <span className={styles.entryChange}>
                          <SkeletonText inline width="4.5rem" />
                        </span>
                      </div>
                      <div className={styles.entryMeta}>
                        <SkeletonText inline width={w} />
                        <span className={styles.entryBalance}>
                          <SkeletonText inline width="6rem" />
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {history.status === "error" && (
              <p className={styles.historyError}>
                Could not load history: {history.message}
              </p>
            )}
            {trail && (
              <ol className={`${styles.history} ${motion.fade}`}>
                {trail.entries.map((e) => (
                  <li key={e.id} className={styles.entry}>
                    <div className={styles.entryMain}>
                      <span className={styles.entryTitle}>{entryTitle(e)}</span>
                      <span
                        className={`${styles.entryChange} ${
                          e.change < 0 ? styles.out : styles.in
                        }`}
                      >
                        {signedMoney(e.change, fmt)}
                      </span>
                    </div>
                    <div className={styles.entryMeta}>
                      <span>
                        {formatEntryDate(e.date)}
                        {e.by ? ` · by ${e.by}` : ""}
                      </span>
                      <span className={styles.entryBalance}>
                        Balance {fmt(e.balance)}
                      </span>
                    </div>
                    {e.note && <p className={styles.entryNote}>{e.note}</p>}
                  </li>
                ))}
              </ol>
            )}
            {trail && !trail.matchesStoredBalance && (
              <p className={styles.historyError}>
                The history adds up to {formatUSD(trail.closingBalance)}, but
                the stored balance is {formatUSD(deposit.balance_usd)}.
              </p>
            )}
          </div>

          {/* Actions */}
          {isHeld && (
            <div className={styles.actions}>
              <Button
                onClick={() => {
                  onOpenChange(false);
                  onRelease(deposit);
                }}
                className={styles.releaseBtn}
              >
                Release
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  onOpenChange(false);
                  onEdit(deposit);
                }}
              >
                Edit
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
