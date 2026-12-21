"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AgentSelector } from "./AgentSelector";
import type { AgentDepositAgent } from "./types";
import {
  LoadingStatus,
  Skeleton,
  SkeletonControl,
} from "@/components/shared/Skeleton";
import styles from "./AgentDepositForm.module.css";

export interface AgentDepositFormValues {
  agentId: string | null;
  receivedGBP: string;
  receiptNumber: string;
  notes: string;
}

interface AgentDepositFormProps {
  agents: AgentDepositAgent[];
  values: AgentDepositFormValues;
  onChange: (next: AgentDepositFormValues) => void;
  onSubmit: () => void;
  errorMessage?: string | null;
  submitting?: boolean;
  rateMissing?: boolean;
}

export function AgentDepositForm({
  agents,
  values,
  onChange,
  onSubmit,
  errorMessage,
  submitting,
  rateMissing,
}: AgentDepositFormProps) {
  const numericAmount = Number(values.receivedGBP);
  const validAmount =
    values.receivedGBP !== "" &&
    Number.isFinite(numericAmount) &&
    numericAmount > 0;
  const canSubmit =
    !!values.agentId &&
    validAmount &&
    values.receiptNumber.trim().length > 0 &&
    !rateMissing &&
    !submitting;

  function patch<K extends keyof AgentDepositFormValues>(
    key: K,
    val: AgentDepositFormValues[K]
  ) {
    onChange({ ...values, [key]: val });
  }

  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) onSubmit();
      }}
      noValidate
    >
      <AgentSelector
        agents={agents}
        value={values.agentId}
        onChange={(id) => patch("agentId", id)}
      />

      <div className={styles.field}>
        <Label htmlFor="received">Cash received (GBP)</Label>
        <Input
          id="received"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          placeholder="e.g. 10000"
          value={values.receivedGBP}
          onChange={(e) => patch("receivedGBP", e.target.value)}
          onFocus={() => { if (values.receivedGBP === "0") patch("receivedGBP", ""); }}
          onBlur={() => { if (values.receivedGBP === "") patch("receivedGBP", "0"); }}
          required
        />
      </div>

      <div className={styles.field}>
        <Label htmlFor="receipt">Receipt number</Label>
        <Input
          id="receipt"
          type="text"
          placeholder="e.g. R-2026-0042"
          value={values.receiptNumber}
          onChange={(e) => patch("receiptNumber", e.target.value)}
          required
        />
      </div>

      <div className={styles.field}>
        <Label htmlFor="notes">Notes (optional)</Label>
        <Textarea
          id="notes"
          rows={3}
          value={values.notes}
          onChange={(e) => patch("notes", e.target.value)}
        />
      </div>

      {errorMessage && (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      {rateMissing && (
        <Alert variant="destructive">
          <AlertDescription>
            Today's send rate has not been entered. Enter today's rates before
            recording an agent deposit.
          </AlertDescription>
        </Alert>
      )}

      <Button type="submit" disabled={!canSubmit} className={styles.submit}>
        {submitting ? "Saving…" : "Record Agent Deposit"}
      </Button>
    </form>
  );
}

/** The deposit form while agents and today's rate load: same fields. */
export function AgentDepositFormSkeleton() {
  const fields: [string, boolean][] = [
    ["Agent", false],
    ["Cash received (GBP)", false],
    ["Receipt number", false],
    ["Notes (optional)", true],
  ];
  return (
    <div className={styles.form} aria-busy>
      <LoadingStatus label="Loading agents and today's rate" />
      {fields.map(([label, multiline]) => (
        <div key={label} className={styles.field} aria-hidden>
          <Label>{label}</Label>
          <SkeletonControl multiline={multiline} />
        </div>
      ))}
      <Skeleton radius="md" width="100%" height="2.5rem" style={{ marginTop: "0.25rem" }} />
    </div>
  );
}
