"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AlertTriangle } from "lucide-react";
import { useMoney } from "@/lib/use-money";
import { UNCOLLECTED_BALANCE_THRESHOLD } from "@/lib/constants";
import styles from "./HighBalanceWarningDialog.module.css";

interface HighBalanceWarningDialogProps {
  agents: { id: string; name: string; balance_usd: number }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function HighBalanceWarningDialog({
  agents,
  open,
  onOpenChange,
}: HighBalanceWarningDialogProps) {
  // Balances and the limit are stored in USD; shown in the display currency.
  const money = useMoney();
  const limit = money.format(UNCOLLECTED_BALANCE_THRESHOLD, "USD").replace(/\.00$/, "");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <span className={styles.titleRow}>
              <AlertTriangle size={20} className={styles.icon} />
              High Balance Warning
            </span>
          </DialogTitle>
          <DialogDescription>
            The following agents have uncollected balances at or above {limit}.
          </DialogDescription>
        </DialogHeader>
        <div className={styles.list}>
          {agents.map((agent) => (
            <div key={agent.id} className={styles.row}>
              <span className={styles.agentName}>{agent.name}</span>
              <span className={styles.balance}>
                {money.format(agent.balance_usd, "USD")}
              </span>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
