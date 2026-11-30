import { PageHeader } from "@/components/shared/PageHeader";
import { LoadingStatus } from "@/components/shared/Skeleton";
import { AgentDepositFormSkeleton } from "@/components/agent-deposits/AgentDepositForm";
import { ConversionPreviewCard } from "@/components/agent-deposits/ConversionPreviewCard";
import styles from "./agent-deposits.module.css";

/** The record-deposit page before anything has loaded. */
export function AgentDepositsPageSkeleton() {
  return (
    <div>
      <LoadingStatus label="Loading Record Agent Deposit" />
      <PageHeader
        title="Record Agent Deposit"
        description="Log cash received from an agent. Today's rate is applied automatically."
      />
      <div className={styles.layout}>
        <div className={styles.left}>
          <AgentDepositFormSkeleton />
        </div>
        <div className={styles.right}>
          <ConversionPreviewCard agent={null} receivedGBP={0} rate={null} loading />
        </div>
      </div>
    </div>
  );
}
