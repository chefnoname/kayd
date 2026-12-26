/**
 * Pages Kayd can switch off for one organisation (Kayd Console → organisation
 * → Pages). `organisations.hidden_pages` holds the keys that are off; empty
 * means everything is on. Core pages (dashboard, agents, agent deposits,
 * locations, end of day, team, profile) can't be switched off.
 *
 * This hides the page and its menu link. It does not hide the data from the
 * database, so it is a tidy-up for clients who don't use a page, not a lock.
 */
export const SWITCHABLE_PAGES = [
  { key: "deposits", href: "/deposits", label: "Deposits", note: "Money held for individual customers" },
  { key: "payouts", href: "/payouts", label: "Payouts", note: "Customer payouts with a typed-in rate" },
  { key: "sales", href: "/sales", label: "Sales Transactions", note: "Collected pounds sold on for dollars" },
  { key: "collections", href: "/cash-in-transit", label: "HQ Collections", note: "Cash collected from offices" },
  { key: "expenses", href: "/expenses", label: "Expenses", note: "Monthly money in and out, admins only" },
] as const;

export type PageKey = (typeof SWITCHABLE_PAGES)[number]["key"];

const KEYS = new Set<string>(SWITCHABLE_PAGES.map((p) => p.key));

/** Keeps only known keys, once each. Anything else (null, junk, old keys) is dropped. */
export function cleanHiddenPages(value: unknown): PageKey[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.filter((v): v is PageKey => typeof v === "string" && KEYS.has(v))));
}

/** The switched-off page a path belongs to, or null when the path is allowed. */
export function hiddenPageFor(pathname: string, hidden: readonly string[]) {
  return (
    SWITCHABLE_PAGES.find(
      (p) => hidden.includes(p.key) && (pathname === p.href || pathname.startsWith(`${p.href}/`))
    ) ?? null
  );
}

/** True when a menu link should not be shown. */
export function isHiddenHref(href: string, hidden: readonly string[]): boolean {
  return SWITCHABLE_PAGES.some((p) => p.href === href && hidden.includes(p.key));
}
