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
import { formatCurrency } from "@/lib/utils";
import { payoutOtherSide } from "./payoutMath";
import type { Payout, PayoutCurrency } from "./types";
import styles from "@/components/shared/Ledger.module.css";

interface PayoutModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The payout to edit, or null to add one. */
  payout: Payout | null;
  defaultDate: string;
  /** Office names offered as suggestions; any other place can be typed. */
  locations: string[];
  onSaved: (date: string) => void;
}

export function PayoutModal({
  open,
  onOpenChange,
  payout,
  defaultDate,
  locations,
  onSaved,
}: PayoutModalProps) {
  const [reference, setReference] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [location, setLocation] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<PayoutCurrency>("GBP");
  // Deliberately starts empty on every new payout: the office sets this rate
  // itself, so it is never filled in from the daily send or receive rate.
  const [rate, setRate] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReference(payout?.reference ?? "");
    setCustomerName(payout?.customer_name ?? "");
    setLocation(payout?.location ?? "");
    setAmount(payout ? String(payout.amount) : "");
    setCurrency(payout?.currency ?? "GBP");
    setRate(payout ? String(payout.rate) : "");
    setDate(payout?.date ?? defaultDate);
    setNotes(payout?.notes ?? "");
    setError(null);
    setSaving(false);
  }, [open, payout, defaultDate]);

  const other = payoutOtherSide(Number(amount), currency, Number(rate));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Number(amount);
    const rateNum = Number(rate);
    if (!reference.trim()) return setError("Reference number is required.");
    if (!customerName.trim()) return setError("Customer name is required.");
    if (!location.trim()) return setError("Location is required.");
    if (!Number.isFinite(amt) || amt < 0.01) {
      return setError("Amount must be greater than 0.");
    }
    if (!Number.isFinite(rateNum) || rateNum < 0.000001) {
      return setError("Enter the rate for this payout.");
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
      reference: reference.trim(),
      customer_name: customerName.trim(),
      location: location.trim(),
      amount: amt,
      currency,
      rate: rateNum,
      date,
      notes: notes.trim() || null,
    };
    const { data, error: saveError } = payout
      ? await supabase
          .from("payouts")
          .update(values)
          .eq("organisation_id", orgId)
          .eq("id", payout.id)
          .select("id")
      : await supabase
          .from("payouts")
          .insert({ ...values, organisation_id: orgId })
          .select("id");
    setSaving(false);
    if (saveError) {
      return setError(
        saveError.code === "23505"
          ? `Reference ${values.reference} has already been paid out.`
          : saveError.message
      );
    }
    if (!data?.length) return setError("This payout no longer exists. Reload the page.");

    onOpenChange(false);
    onSaved(date);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{payout ? "Edit payout" : "Add payout"}</DialogTitle>
          <DialogDescription>Record money paid out to a customer.</DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className={styles.form}>
          <div className={styles.row}>
            <div className={styles.field}>
              <Label htmlFor="payout-reference">Reference number</Label>
              <Input
                id="payout-reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={60}
                required
              />
            </div>
            <div className={styles.field}>
              <Label htmlFor="payout-date">Date</Label>
              <Input
                id="payout-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className={styles.row}>
            <div className={styles.field}>
              <Label htmlFor="payout-name">Customer name</Label>
              <Input
                id="payout-name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                maxLength={120}
                required
              />
            </div>
            <div className={styles.field}>
              <Label htmlFor="payout-location">Payout location</Label>
              <Input
                id="payout-location"
                list="payout-locations"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                maxLength={120}
                required
              />
              <datalist id="payout-locations">
                {locations.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
            </div>
          </div>

          <div className={styles.row}>
            <div className={styles.field}>
              <Label htmlFor="payout-amount">Amount</Label>
              <Input
                id="payout-amount"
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
              <Label htmlFor="payout-currency">Currency</Label>
              <select
                id="payout-currency"
                className={styles.select}
                value={currency}
                onChange={(e) => setCurrency(e.target.value as PayoutCurrency)}
              >
                <option value="GBP">Pounds (£)</option>
                <option value="USD">Dollars ($)</option>
              </select>
            </div>
          </div>

          <div className={styles.field}>
            <Label htmlFor="payout-rate">Payout rate ($ for £1)</Label>
            <Input
              id="payout-rate"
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
              Your office&apos;s own rate for this payout. It doesn&apos;t change the daily
              send or receive rate.
            </p>
          </div>

          {other && (
            <div className={styles.preview}>
              <span>At this rate</span>
              <strong>
                {currency === "GBP"
                  ? `${formatCurrency(Number(amount), "GBP")} out, ${formatCurrency(other.amount, "USD")} in`
                  : `${formatCurrency(other.amount, "GBP")} out, ${formatCurrency(Number(amount), "USD")} in`}
              </strong>
            </div>
          )}

          <div className={styles.field}>
            <Label htmlFor="payout-notes">Notes (optional)</Label>
            <Textarea
              id="payout-notes"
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
              {saving ? "Saving…" : payout ? "Save changes" : "Add payout"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
