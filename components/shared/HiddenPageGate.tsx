"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { hiddenPageFor } from "@/lib/pages";
import { useHiddenPages } from "@/lib/use-hidden-pages";
import styles from "./HiddenPageGate.module.css";

/** Shows a short notice instead of a page Kayd has switched off for this organisation. */
export function HiddenPageGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const page = hiddenPageFor(pathname, useHiddenPages());
  if (!page) return <>{children}</>;
  return (
    <div className={styles.notice} role="status">
      <h1 className={styles.title}>{page.label} is switched off</h1>
      <p className={styles.text}>This page isn&apos;t part of your Kayd set-up. Contact Kayd if you need it.</p>
      <Link href="/dashboard" className={styles.link}>
        Back to the dashboard
      </Link>
    </div>
  );
}
