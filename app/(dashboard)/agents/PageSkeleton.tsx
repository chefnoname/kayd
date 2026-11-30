import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { CurrencyToggleSkeleton } from "@/components/shared/CurrencyToggle";
import {
  SkeletonButton,
  SkeletonControl,
  SkeletonText,
} from "@/components/shared/Skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AgentTableSkeleton } from "@/components/agents/AgentTableSkeleton";
import searchStyles from "@/components/agents/AgentSearchBar.module.css";
import styles from "./agents.module.css";

/** The agents page before anything has loaded (route change, app start). */
export function AgentsPageSkeleton() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="Agents"
        titleAside={<CurrencyToggleSkeleton />}
        description="View, manage and settle balances across your agent network."
        actions={
          <div className={styles.headerMeta}>
            <span className={styles.metaPill}>
              <span>Total agents</span>
              <span className={styles.metaValue}>
                <SkeletonText inline width="1.5ch" />
              </span>
            </span>
            <span className={styles.metaPill}>
              <span>Outstanding</span>
              <span className={styles.metaValue}>
                <SkeletonText inline width="5rem" />
              </span>
            </span>
            <SkeletonButton width="6.5rem" />
          </div>
        }
      />
      <div className={styles.summaryGrid}>
        {["Total Outstanding", "Agents Settled Today"].map((label, i) => (
          <Card key={label}>
            <CardHeader>
              <CardTitle className={styles.summaryLabel}>{label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className={styles.summaryValue}>
                <SkeletonText width={i === 0 ? "9rem" : "2ch"} />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className={searchStyles.wrap} aria-hidden>
        <div className={searchStyles.searchField}>
          <SkeletonControl />
        </div>
      </div>
      <AgentTableSkeleton />
    </div>
  );
}
