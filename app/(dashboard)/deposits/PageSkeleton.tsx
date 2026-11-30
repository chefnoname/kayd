"use client";

import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { CurrencyToggleSkeleton } from "@/components/shared/CurrencyToggle";
import { SkeletonButton } from "@/components/shared/Skeleton";
import { DepositSummaryCards } from "@/components/deposits/DepositSummaryCards";
import { DepositTable } from "@/components/deposits/DepositTable";
import styles from "./deposits.module.css";

const noop = () => {};

/** The deposit ledger before anything has loaded (route change, app start). */
export function DepositsPageSkeleton() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="Deposit ledger"
        titleAside={<CurrencyToggleSkeleton />}
        description="Money held on behalf of individuals."
        actions={<SkeletonButton width="7rem" />}
      />
      <DepositSummaryCards totalHeldUSD={0} activeCount={0} loading />
      <DepositTable
        loading
        deposits={[]}
        filter="all"
        onFilterChange={noop}
        onRelease={noop}
        onEdit={noop}
        onRowClick={noop}
      />
    </div>
  );
}
