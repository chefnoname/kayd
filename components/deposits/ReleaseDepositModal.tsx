"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { createClient } from "@/lib/supabase";
import { formatUSD } from "@/lib/utils";
import { checkReleaseAmount, fromCents, toCents } from "./history";
import type { Deposit } from "./types";
import styles from "./DepositModal.module.css";

interface ReleaseDepositModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deposit: Deposit | null;
  onReleased: () => void;
}

export function ReleaseDepositModal({
  open,
  onOpenChange,
  deposit,
  onReleased,
}: ReleaseDepositModalProps) {
  const [amount, setAmount] = useState("");
  const [releasedTo, setReleasedTo] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setAmount(deposit ? deposit.balance_usd.toFixed(2) : "");
      setReleasedTo("");
      setNote("");
      setError(null);
      setSaving(false);
    }
  }, [open, deposit]);

  const remaining = deposit?.balance_usd ?? 0;
  const check = checkReleaseAmount(amount, remaining);
  const after = check.ok
    ? fromCents(toCents(remaining) - toCents(check.amount))
    : null;
  const isFull = after === 0;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!deposit) return;
    setError(null);

    if (!check.ok) return setError(check.error);
    const trimmed = releasedTo.trim();
    if (!trimmed) return setError("“Released to” is required.");

    setSaving(true);
    const supabase = createClient();
    // The database locks the deposit, re-checks the remaining balance and
    // records the release in the deposit's history in one step.
    const { error: rpcError } = await supabase.rpc(
      "release_individual_deposit",
      {
        p_deposit_id: deposit.id,
        p_amount: check.amount,
        p_released_to: trimmed,
        p_note: note.trim() || null,
      }
    );
    setSaving(false);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }

    onOpenChange(false);
    onReleased();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Release deposit</DialogTitle>
          <DialogDescription>
            Hand back all or part of the remaining balance. Each release is
            kept in the deposit&apos;s history and cannot be undone.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className={styles.form}>
          {deposit && (
            <div className={styles.summary}>
              <div className={styles.summaryRow}>
                <span className={styles.summaryLabel}>Holder</span>
                <span className={styles.summaryValue}>
                  {deposit.holder_name}
                </span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryLabel}>Deposited</span>
                <span className={styles.summaryValue}>
                  {formatUSD(deposit.amount_usd)}
                </span>
              </div>
              <div className={styles.summaryRow}>
                <span className={styles.summaryLabel}>Remaining</span>
                <span className={styles.summaryValue}>
                  {formatUSD(remaining)}
                </span>
              </div>
            </div>
          )}

          <div className={styles.field}>
            <Label htmlFor="release-amount">Amount to release (USD)</Label>
            <Input
              id="release-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              max={remaining.toFixed(2)}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              autoFocus
            />
            <span className={styles.hint}>
              {check.ok
                ? isFull
                  ? "Releases the full balance. The deposit will be marked released."
                  : `${formatUSD(after ?? 0)} will remain held.`
                : amount.trim()
                  ? check.error
                  : `Up to ${formatUSD(remaining)}.`}
            </span>
          </div>

          <div className={styles.field}>
            <Label htmlFor="released-to">Released to</Label>
            <Input
              id="released-to"
              value={releasedTo}
              onChange={(e) => setReleasedTo(e.target.value)}
              required
              placeholder="Name of person who collected"
            />
          </div>

          <div className={styles.field}>
            <Label htmlFor="release-note">Note (optional)</Label>
            <Textarea
              id="release-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. first instalment, refund agreed by phone"
            />
          </div>

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !check.ok}>
              {saving
                ? "Releasing…"
                : isFull
                  ? "Release full balance"
                  : "Confirm release"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
