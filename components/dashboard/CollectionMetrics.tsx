"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";
import { toDateString } from "@/lib/utils";
import { useMoney } from "@/lib/use-money";
import { LoadingStatus, SkeletonText } from "@/components/shared/Skeleton";
import motion from "@/components/shared/motion.module.css";
import styles from "./CollectionMetrics.module.css";

const LABELS = ["Today", "This week", "This month", "Deposit conversion rate"];

interface CollectionMetricsProps {
  orgId: string;
}

function getMondayOfWeek(): string {
  const d = new Date();
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d);
  monday.setDate(diff);
  return toDateString(monday);
}

function getFirstOfMonth(): string {
  const d = new Date();
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  return toDateString(first);
}

export function CollectionMetrics({ orgId }: CollectionMetricsProps) {
  // GBP received plus the stored USD equivalents (each at its deposit's rate),
  // so $ mode shows what was actually booked rather than today's-rate estimates.
  const [daily, setDaily] = useState({ gbp: 0, usd: 0 });
  const [weekly, setWeekly] = useState({ gbp: 0, usd: 0 });
  const [monthly, setMonthly] = useState({ gbp: 0, usd: 0 });
  const money = useMoney();
  const [conversionRate, setConversionRate] = useState<number | null>(null);
  // Presentation only: placeholders until the first figures arrive, instead
  // of a row of zeros.
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    const today = toDateString();
    const monday = getMondayOfWeek();
    const firstOfMonth = getFirstOfMonth();

    (async () => {
      const [
        { data: dailyRows },
        { data: weeklyRows },
        { data: monthlyRows },
        { count: totalCount },
        { count: releasedCount },
      ] = await Promise.all([
        supabase
          .from("agent_deposits")
          .select("amount_received_gbp, amount_usd_equivalent")
          .eq("organisation_id", orgId)
          .eq("date", today),
        supabase
          .from("agent_deposits")
          .select("amount_received_gbp, amount_usd_equivalent")
          .eq("organisation_id", orgId)
          .gte("date", monday),
        supabase
          .from("agent_deposits")
          .select("amount_received_gbp, amount_usd_equivalent")
          .eq("organisation_id", orgId)
          .gte("date", firstOfMonth),
        supabase
          .from("individual_deposits")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", orgId),
        supabase
          .from("individual_deposits")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", orgId)
          .eq("status", "released"),
      ]);

      if (cancelled) return;

      const sums = (rows: any[] | null) =>
        (rows ?? []).reduce(
          (acc: { gbp: number; usd: number }, r: any) => ({
            gbp: acc.gbp + Number(r.amount_received_gbp),
            usd: acc.usd + Number(r.amount_usd_equivalent),
          }),
          { gbp: 0, usd: 0 }
        );

      setDaily(sums(dailyRows));
      setWeekly(sums(weeklyRows));
      setMonthly(sums(monthlyRows));

      const total = totalCount ?? 0;
      const released = releasedCount ?? 0;
      if (total > 0) {
        setConversionRate((released / total) * 100);
      } else {
        setConversionRate(null);
      }
      setLoaded(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [orgId]);

  if (!loaded) return <CollectionMetricsSkeleton />;

  const rows: [string, string][] = [
    ["Today", money.format(daily.gbp, "GBP", { known: { USD: daily.usd } })],
    ["This week", money.format(weekly.gbp, "GBP", { known: { USD: weekly.usd } })],
    ["This month", money.format(monthly.gbp, "GBP", { known: { USD: monthly.usd } })],
    [
      "Deposit conversion rate",
      conversionRate !== null ? `${conversionRate.toFixed(1)}%` : "—",
    ],
  ];

  return (
    <section className={styles.card} aria-labelledby="collections-title">
      <h2 id="collections-title" className={styles.title}>
        Collections
      </h2>
      <dl className={`${styles.rows} ${motion.fade}`}>
        {rows.map(([label, value]) => (
          <div key={label} className={styles.row}>
            <dt className={styles.label}>{label}</dt>
            <dd className={styles.value}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The collections card before its figures arrive. */
export function CollectionMetricsSkeleton() {
  return (
    <section className={styles.card} aria-labelledby="collections-title" aria-busy>
      <h2 id="collections-title" className={styles.title}>
        Collections
      </h2>
      <LoadingStatus label="Loading collections" />
      <dl className={styles.rows}>
        {LABELS.map((label) => (
          <div key={label} className={styles.row}>
            <dt className={styles.label}>{label}</dt>
            <dd className={styles.value}>
              <SkeletonText
                inline
                width={label.startsWith("Deposit") ? "3.5rem" : "6.5rem"}
              />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
