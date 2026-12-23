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
import { getOrganisationId } from "@/lib/org";
import { convertGBPtoUSD, formatGBP, formatUSD } from "@/lib/utils";
import type { Sale } from "./types";
import styles from "@/components/shared/Ledger.module.css";

interface SaleModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The sale to edit, or null to add one. */
  sale: Sale | null;
  defaultDate: string;
  onSaved: (date: string) => void;
}

export function SaleModal({
  open,
  onOpenChange,
  sale,
  defaultDate,
  onSaved,
}: SaleModalProps) {
  const [sentTo, setSentTo] = useState("");
  const [amount, setAmount] = useState("");
  // Starts empty on every new sale: it is the rate the sale was made at, so it
  // is never filled in from the daily send or receive rate.
  const [rate, setRate] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSentTo(sale?.sent_to ?? "");
    setAmount(sale ? String(sale.amount_gbp) : "");
    setRate(sale ? String(sale.rate) : "");
    setDate(sale?.date ?? defaultDate);
    setNotes(sale?.notes ?? "");
    setError(null);
    setSaving(false);
  }, [open, sale, defaultDate]);

  // A preview only: the saved dollars are worked out by the database.
  const dollarsIn = convertGBPtoUSD(Number(amount), Number(rate));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Number(amount);
    const rateNum = Number(rate);
    if (!sentTo.trim()) return setError("Enter who or where the money was sent to.");
    if (!Number.isFinite(amt) || amt < 0.01) {
      return setError("Pounds sold must be greater than 0.");
    }
    if (!Number.isFinite(rateNum) || rateNum < 0.000001) {
      return setError("Enter the rate for this sale.");
    }
    if (!date) return setError("Date is required.");

    setSaving(true);
    const supabase = createClient();
    const orgId = await getOrganisationId();
    if (!orgId) {
      setSaving(false);
      return setError("Your account is not attached to an organisation.");
    }
    const values = {
      sent_to: sentTo.trim(),
      amount_gbp: amt,
      rate: rateNum,
      date,
      notes: notes.trim() || null,
    };
    const { data, error: saveError } = sale
      ? await supabase
          .from("sales")
          .update(values)
          .eq("organisation_id", orgId)
          .eq("id", sale.id)
          .select("id")
      : await supabase
          .from("sales")
          .insert({ ...values, organisation_id: orgId })
          .select("id");
    setSaving(false);
    if (saveError) return setError(saveError.message);
    if (!data?.length) return setError("This sale no longer exists. Reload the page.");

    onOpenChange(false);
    onSaved(date);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{sale ? "Edit sale" : "Add sale"}</DialogTitle>
          <DialogDescription>Record collected pounds sold for dollars.</DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className={styles.form}>
          <div className={styles.row}>
            <div className={styles.field}>
              <Label htmlFor="sale-sent-to">Sent to</Label>
              <Input
                id="sale-sent-to"
                placeholder="e.g. Mogadishu"
                value={sentTo}
                onChange={(e) => setSentTo(e.target.value)}
                maxLength={120}
                required
              />
            </div>
            <div className={styles.field}>
              <Label htmlFor="sale-date">Date</Label>
              <Input
                id="sale-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className={styles.field}>
            <Label htmlFor="sale-amount">Pounds sold (£)</Label>
            <Input
              id="sale-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>

          <div className={styles.field}>
            <Label htmlFor="sale-rate">Sale rate ($ for £1)</Label>
            <Input
              id="sale-rate"
              type="number"
              inputMode="decimal"
              min="0.000001"
              step="0.000001"
              placeholder="e.g. 1.2500"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              required
            />
            <p className={styles.hint}>
              The rate this sale was made at. It doesn&apos;t change the daily send or
              receive rate.
            </p>
          </div>

          {dollarsIn > 0 && Number.isFinite(dollarsIn) && (
            <div className={styles.preview}>
              <span>At this rate</span>
              <strong>
                {formatGBP(Number(amount))} out, {formatUSD(dollarsIn)} in
              </strong>
            </div>
          )}

          <div className={styles.field}>
            <Label htmlFor="sale-notes">Notes (optional)</Label>
            <Textarea
              id="sale-notes"
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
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
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : sale ? "Save changes" : "Add sale"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
