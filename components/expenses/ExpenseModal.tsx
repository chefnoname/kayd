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
import { CATEGORIES, type Expense, type ExpenseDirection } from "./types";
import styles from "@/components/shared/Ledger.module.css";

const OTHER = "__other__";

interface ExpenseModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The entry to edit, or null to add one. */
  expense: Expense | null;
  /** Date a new entry starts on. */
  defaultDate: string;
  onSaved: (date: string) => void;
}

export function ExpenseModal({
  open,
  onOpenChange,
  expense,
  defaultDate,
  onSaved,
}: ExpenseModalProps) {
  const [direction, setDirection] = useState<ExpenseDirection>("out");
  const [category, setCategory] = useState("");
  const [customCategory, setCustomCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const dir = expense?.direction ?? "out";
    const known = !expense || CATEGORIES[dir].includes(expense.category);
    setDirection(dir);
    setCategory(known ? (expense?.category ?? "") : OTHER);
    setCustomCategory(known ? "" : (expense?.category ?? ""));
    setAmount(expense ? String(expense.amount_gbp) : "");
    setDate(expense?.date ?? defaultDate);
    setDescription(expense?.description ?? "");
    setError(null);
    setSaving(false);
  }, [open, expense, defaultDate]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Number(amount);
    const cat = (category === OTHER ? customCategory : category).trim();
    if (!cat) return setError("Choose a category.");
    if (!Number.isFinite(amt) || amt < 0.01) {
      return setError("Amount must be greater than 0.");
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
      direction,
      category: cat,
      amount_gbp: amt,
      date,
      description: description.trim() || null,
    };
    const { data, error: saveError } = expense
      ? await supabase
          .from("expenses")
          .update(values)
          .eq("organisation_id", orgId)
          .eq("id", expense.id)
          .select("id")
      : await supabase
          .from("expenses")
          .insert({ ...values, organisation_id: orgId })
          .select("id");
    setSaving(false);
    if (saveError) return setError(saveError.message);
    if (!data?.length) return setError("This entry no longer exists. Reload the page.");

    onOpenChange(false);
    onSaved(date);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{expense ? "Edit entry" : "Add entry"}</DialogTitle>
          <DialogDescription>
            Record a bill, a salary or other money going out or coming in.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className={styles.form}>
          <div className={styles.row}>
            <div className={styles.field}>
              <Label htmlFor="expense-direction">Type</Label>
              <select
                id="expense-direction"
                className={styles.select}
                value={direction}
                onChange={(e) => {
                  setDirection(e.target.value as ExpenseDirection);
                  setCategory("");
                }}
              >
                <option value="out">Money out</option>
                <option value="in">Money in</option>
              </select>
            </div>
            <div className={styles.field}>
              <Label htmlFor="expense-category">Category</Label>
              <select
                id="expense-category"
                className={styles.select}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
              >
                <option value="">Select category</option>
                {CATEGORIES[direction].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value={OTHER}>Other…</option>
              </select>
            </div>
          </div>

          {category === OTHER && (
            <div className={styles.field}>
              <Label htmlFor="expense-custom">Category name</Label>
              <Input
                id="expense-custom"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                maxLength={60}
                required
              />
            </div>
          )}

          <div className={styles.row}>
            <div className={styles.field}>
              <Label htmlFor="expense-amount">Amount (GBP)</Label>
              <Input
                id="expense-amount"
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
              <Label htmlFor="expense-date">Date</Label>
              <Input
                id="expense-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className={styles.field}>
            <Label htmlFor="expense-description">Notes (optional)</Label>
            <Textarea
              id="expense-description"
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. December electricity"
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
              {saving ? "Saving…" : expense ? "Save changes" : "Add entry"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
