import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { CurrencyToggleSkeleton } from "@/components/shared/CurrencyToggle";
import { Skeleton } from "@/components/shared/Skeleton";
import { EODSummaryPanelSkeleton } from "@/components/eod/EODSummaryPanel";
import { ClosingBalanceInputSkeleton } from "@/components/eod/ClosingBalanceInput";
import styles from "./eod.module.css";

/** The end-of-day body while today's balance loads. */
export function EndOfDayBodySkeleton() {
  return (
    <>
      <EODSummaryPanelSkeleton />
      <div className={styles.inputsRow}>
        <ClosingBalanceInputSkeleton />
        <Skeleton radius="lg" width="100%" height="4rem" />
      </div>
    </>
  );
}

/** End of day before anything has loaded (route change, app start). */
export function EndOfDayPageSkeleton() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="End of day"
        titleAside={<CurrencyToggleSkeleton />}
        description="Reconcile today's cash and lock the day."
      />
      <EndOfDayBodySkeleton />
    </div>
  );
}
