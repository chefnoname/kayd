"use client";

import Link from "next/link";
import { useAtomValue } from "jotai";
import { attentionAtom } from "@/lib/atoms";
import { UNCOLLECTED_BALANCE_THRESHOLD } from "@/lib/constants";
import { useMoney } from "@/lib/use-money";
import { Pill } from "@/components/shared/Pill";
import { LoadingStatus, Skeleton, SkeletonText } from "@/components/shared/Skeleton";
import motion from "@/components/shared/motion.module.css";
import styles from "./NeedsAttention.module.css";

/**
 * What needs action today: agents over the uncollected-balance limit and
 * offices overdue a collection. Reads the shared attention state so it
 * always agrees with the sidebar badges.
 */
export function NeedsAttention() {
  const { highBalanceAgents, overdueOffices, loaded } =
    useAtomValue(attentionAtom);
  const total = highBalanceAgents.length + overdueOffices.length;
  const money = useMoney();
  // The limit is set in USD; it is shown in the display currency like the
  // balances so the sentence never mixes currencies.
  const limit = money.format(UNCOLLECTED_BALANCE_THRESHOLD, "USD").replace(
    /\.00$/,
    ""
  );

  return (
    <section className={styles.card} aria-labelledby="needs-attention-title">
      <div className={styles.head}>
        <h2 id="needs-attention-title" className={styles.title}>
          Needs attention
        </h2>
        {total > 0 && (
          <span className={styles.count}>
            {total} item{total === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {!loaded && total === 0 ? (
        <NeedsAttentionItemsSkeleton />
      ) : total === 0 ? (
        <p className={`${styles.empty} ${motion.fade}`}>
          Nothing needs attention. No agent is over the balance limit and no
          office is overdue a collection.
        </p>
      ) : (
        <ul className={`${styles.list} ${motion.fade}`}>
          {highBalanceAgents.map((a) => (
            <li key={`a-${a.id}`} className={styles.item}>
              <Pill tone="danger">High balance</Pill>
              <span className={styles.text}>
                <strong>{a.name}</strong> owes{" "}
                <strong className={styles.figure}>
                  {money.format(a.balance_usd, "USD")}
                </strong>
                , over the {limit} limit
              </span>
              <Link href="/agent-deposits" className={styles.action}>
                Record deposit
                <span className={styles.srOnly}> for {a.name}</span>
              </Link>
            </li>
          ))}
          {overdueOffices.map((o) => (
            <li key={`o-${o.id}`} className={styles.item}>
              <Pill tone="danger">Overdue</Pill>
              <span className={styles.text}>
                <strong>{o.name}</strong>
                {o.days === null ? (
                  " has no collections logged yet"
                ) : (
                  <>
                    {" "}
                    holds{" "}
                    <strong className={styles.figure}>
                      {money.format(o.cash_held_gbp, "GBP")}
                    </strong>
                    , {o.days} days since last collection
                  </>
                )}
              </span>
              <Link href="/locations" className={styles.action}>
                Log collection
                <span className={styles.srOnly}> for {o.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NeedsAttentionItemsSkeleton() {
  return (
    <div aria-busy>
      <LoadingStatus label="Checking agents and offices" />
      <ul className={styles.list} aria-hidden>
        {["78%", "64%"].map((w) => (
          <li key={w} className={styles.item}>
            <Skeleton radius="pill" width="5.75rem" height="1.375rem" />
            <span className={styles.text}>
              <SkeletonText width={w} />
            </span>
            <span className={styles.action}>
              <SkeletonText inline width="7rem" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The whole card, for page-level loading skeletons. */
export function NeedsAttentionSkeleton() {
  return (
    <section className={styles.card} aria-labelledby="needs-attention-title">
      <div className={styles.head}>
        <h2 id="needs-attention-title" className={styles.title}>
          Needs attention
        </h2>
      </div>
      <NeedsAttentionItemsSkeleton />
    </section>
  );
}
