"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Building2, CalendarDays, LayoutDashboard, Users, type LucideIcon } from "lucide-react";
import { createClient } from "@/lib/supabase";
import { resetToPath } from "@/lib/session-reset";
import styles from "@/app/console/console.module.css";

type NavLink = { href: string; label: string; icon: LucideIcon; match: string[] };

/** Links in groups, like the client app's side menu. Group names stay one word. */
const GROUPS: { title: string | null; links: NavLink[] }[] = [
  {
    title: null,
    links: [{ href: "/console", label: "Overview", icon: LayoutDashboard, match: ["/console", "/console/search"] }],
  },
  {
    title: "Clients",
    links: [
      { href: "/console/organisations", label: "Organisations", icon: Building2, match: ["/console/organisations"] },
      { href: "/console/people", label: "People", icon: Users, match: ["/console/people"] },
    ],
  },
  {
    title: "Oversight",
    links: [{ href: "/console/activity", label: "Activity log", icon: Activity, match: ["/console/activity"] }],
  },
  {
    title: "Business",
    links: [
      { href: "/console/subscriptions", label: "Subscriptions", icon: CalendarDays, match: ["/console/subscriptions"] },
    ],
  },
];

function isActive(pathname: string, match: string[]): boolean {
  return match.some((m) =>
    m === "/console" ? pathname === "/console" : pathname === m || pathname.startsWith(`${m}/`)
  );
}

export function ConsoleNav({ staffName }: { staffName: string }) {
  const pathname = usePathname();

  async function signOut() {
    await createClient().auth.signOut();
    resetToPath("/console/login");
  }

  return (
    <nav aria-label="Console" className={styles.nav}>
      <div className={styles.brand}>
        <span className={styles.brandName}>Kayd</span>
        <span className={styles.brandTag}>Console</span>
      </div>
      {GROUPS.map((group) => (
        <div key={group.title ?? "top"} className={styles.navGroup}>
          {group.title && <div className={styles.navGroupTitle}>{group.title}</div>}
          {group.links.map(({ href, label, icon: Icon, match }) => {
            const active = isActive(pathname, match);
            return (
              <Link
                key={href}
                href={href}
                className={active ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={18} aria-hidden="true" />
                {label}
              </Link>
            );
          })}
        </div>
      ))}
      <div className={styles.navFooter}>
        <span className={styles.navWho}>
          Signed in as <strong>{staffName}</strong>
        </span>
        <span className={styles.navFootnote}>Every action here is logged</span>
        <button type="button" className={styles.signOut} onClick={signOut}>
          Sign out
        </button>
      </div>
    </nav>
  );
}
