"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useAtomValue } from "jotai";
import { createClient } from "@/lib/supabase";
import { attentionAtom } from "@/lib/atoms";
import { useMasterAccess } from "@/components/shared/MasterAccessProvider";
import { Skeleton, SkeletonText } from "@/components/shared/Skeleton";
import { isHiddenHref } from "@/lib/pages";
import { useHiddenPages } from "@/lib/use-hidden-pages";
import { NAV_GROUPS, activeHref, type NavItem } from "./nav";
import styles from "./Sidebar.module.css";

export function Sidebar() {
  const pathname = usePathname();
  const attention = useAtomValue(attentionAtom);
  // Kayd's master account sees what the client's admin sees, minus a profile
  // of its own (it is not a member of the client's team).
  const viewing = useMasterAccess() !== null;
  const [role, setRole] = useState<string>(viewing ? "admin" : "staff");
  // Presentation only: holds a placeholder where role-only links go.
  const [roleChecked, setRoleChecked] = useState(false);

  // Fetch role once on mount.
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user || cancelled) {
        if (!cancelled) setRoleChecked(true);
        return;
      }

      const { data } = await supabase
        .from("staff_users")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      if (!cancelled && data) setRole(data.role);
      if (!cancelled) setRoleChecked(true);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // On mobile the nav is a horizontal strip: keep the current page in view.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const current = navRef.current?.querySelector<HTMLElement>(
      '[aria-current="page"]'
    );
    current?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [pathname, role]);

  // Pages Kayd has switched off for this organisation.
  const hiddenPages = useHiddenPages();
  const canSee = (item: NavItem) =>
    (!item.roles || item.roles.includes(role)) &&
    !(viewing && item.href === "/dashboard/profile") &&
    !isHiddenHref(item.href, hiddenPages);
  const current = activeHref(
    pathname,
    NAV_GROUPS.flatMap((group) => group.items).filter(canSee)
  );

  // Count badges. The colour says there is an issue and the number says how
  // many; the full wording lives in the accessible label and the tooltip so
  // the badge itself never has text that can wrap or overflow.
  const highCount = attention.highBalanceAgents.length;
  const overdueCount = attention.overdueOffices.length;
  const badges: Record<string, { count: number; tone: string; label: string }> = {};
  if (highCount > 0) {
    badges["/agents"] = {
      count: highCount,
      tone: styles.badgeDanger,
      label: `${highCount} ${highCount === 1 ? "agent is" : "agents are"} over the balance limit`,
    };
  } else if (attention.owingCount > 0) {
    badges["/agents"] = {
      count: attention.owingCount,
      tone: styles.badgeWarning,
      label: `${attention.owingCount} ${attention.owingCount === 1 ? "agent owes" : "agents owe"} money`,
    };
  }
  if (overdueCount > 0) {
    badges["/locations"] = {
      count: overdueCount,
      tone: styles.badgeDanger,
      label: `${overdueCount} ${overdueCount === 1 ? "office is" : "offices are"} overdue a collection`,
    };
  }

  return (
    <aside className={styles.sidebar}>
      <Link href="/dashboard" className={styles.logoLink} aria-label="Kayd dashboard">
        <Image
          src="/kayd-logo.png"
          alt="Kayd"
          width={480}
          height={131}
          className={styles.logo}
          priority
        />
      </Link>
      <nav className={styles.nav} ref={navRef} aria-label="Main">
        {NAV_GROUPS.map((group) => {
          const titleId = `nav-group-${group.id}`;
          // Until the role is known, one placeholder per group stands in for
          // its role-only links.
          const pending = roleChecked
            ? undefined
            : group.items.find((item) => !canSee(item));
          return (
            <div
              key={group.id}
              className={styles.group}
              role={group.title ? "group" : undefined}
              aria-labelledby={group.title ? titleId : undefined}
            >
              {group.title && (
                <span id={titleId} className={styles.groupTitle}>
                  {group.title}
                </span>
              )}
              {group.items.map((item) => {
                const { href, label, icon: Icon, roles } = item;
                if (item === pending) {
                  return (
                    <span
                      key={href}
                      className={`${styles.link} ${styles.placeholder}`}
                      aria-hidden
                    >
                      <Skeleton width={18} height={18} radius="sm" />
                      <span className={styles.label}>
                        <SkeletonText inline width="4.5rem" />
                      </span>
                    </span>
                  );
                }
                if (!canSee(item)) return null;
                const active = href === current;
                const badge = badges[href];
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`${styles.link} ${active ? styles.active : ""} ${
                      roles ? styles.revealed : ""
                    }`}
                    aria-current={active ? "page" : undefined}
                  >
                    <Icon size={18} aria-hidden className={styles.icon} />
                    <span className={styles.label}>{label}</span>
                    {badge && (
                      <span
                        className={`${styles.badge} ${badge.tone}`}
                        title={badge.label}
                      >
                        <span aria-hidden>{badge.count}</span>
                        <span className={styles.srOnly}>, {badge.label}</span>
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
