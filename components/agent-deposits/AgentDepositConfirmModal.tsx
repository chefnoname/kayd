"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { calculateAgentDeposit, formatCurrency } from "@/lib/utils";
import type { AgentDepositAgent } from "./types";
import styles from "./AgentDepositConfirmModal.module.css";

interface AgentDepositConfirmModalProps {
  open: boolean;
  agent: AgentDepositAgent | null;
  receivedGBP: number;
  rate: number;
  receiptNumber: string;
  notes: string;
  submitting?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function AgentDepositConfirmModal({
  open,
  agent,
  receivedGBP,
  rate,
  receiptNumber,
  notes,
  submitting,
  onConfirm,
  onCancel,
}: AgentDepositConfirmModalProps) {
  if (!agent) return null;

  const calc = calculateAgentDeposit(agent.balance_usd, receivedGBP, rate);
  const overpaymentBy = calc.isOverpayment ? Math.abs(calc.newBalance) : 0;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Confirm agent deposit</DialogTitle>
          <DialogDescription>
            Review before writing this to the ledger.
          </DialogDescription>
        </DialogHeader>

        <div className={styles.list}>
          <Row label="Agent" value={agent.name} />
          <Row label="Today's send rate" value={`£1 = $${rate.toFixed(4)}`} />
          <Row label="Cash received" value={formatCurrency(receivedGBP, "GBP")} />
          <Row
            label="USD equivalent"
            value={formatCurrency(calc.usdEquivalent, "USD")}
            strong
          />
          <Divider />
          <Row
            label={agent.balance_usd < 0 ? "Agent in credit" : "Agent owes"}
            value={formatCurrency(Math.abs(agent.balance_usd), "USD")}
          />
          <Row
            label={calc.isOverpayment ? "In credit after" : "Remaining after"}
            value={formatCurrency(Math.abs(calc.newBalance), "USD")}
            strong
          />
          <Row label="Receipt no." value={receiptNumber} />
          {notes && <Row label="Notes" value={notes} />}

          {calc.isFullDeposit && (
            <div className={`${styles.alert} ${styles.success}`}>
              <CheckCircle2 size={16} />
              <span>This settles the account in full</span>
            </div>
          )}
          {calc.isOverpayment && agent.balance_usd >= 0 && (
            <div className={`${styles.alert} ${styles.warning}`}>
              <AlertTriangle size={16} />
              <span>
                Overpayment by{" "}
                <strong>{formatCurrency(overpaymentBy, "USD")}</strong>
              </span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={submitting}>
            Go back
          </Button>
          <Button onClick={onConfirm} disabled={submitting}>
            {submitting ? "Saving…" : "Confirm"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      <span className={strong ? styles.valueStrong : styles.value}>
        {value}
      </span>
    </div>
  );
}

function Divider() {
  return <div className={styles.divider} />;
}
