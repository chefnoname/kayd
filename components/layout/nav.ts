import {
  LayoutDashboard,
  Users,
  Banknote,
  PiggyBank,
  Truck,
  MapPin,
  CalendarCheck,
  Shield,
  UsersRound,
  UserCircle,
  HandCoins,
  Receipt,
  Send,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  /** Only these roles see the link. Left out: everyone does. */
  roles?: string[];
};

export type NavGroup = {
  id: string;
  /** Left out for links that stand on their own, above the groups. */
  title?: string;
  items: NavItem[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "home",
    items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    id: "money",
    title: "Money",
    items: [
      { href: "/agent-deposits", label: "Agent Deposits", icon: Banknote },
      { href: "/deposits", label: "Deposits", icon: PiggyBank },
      { href: "/payouts", label: "Payouts", icon: HandCoins },
      { href: "/sales", label: "Sales Transactions", icon: Send },
      { href: "/cash-in-transit", label: "HQ Collections", icon: Truck },
    ],
  },
  {
    id: "network",
    title: "Agents & offices",
    items: [
      { href: "/agents", label: "Agents", icon: Users },
      { href: "/locations", label: "Locations", icon: MapPin },
    ],
  },
  {
    id: "books",
    title: "Bookkeeping",
    items: [
      { href: "/end-of-day", label: "End of Day", icon: CalendarCheck },
      { href: "/expenses", label: "Expenses", icon: Receipt, roles: ["admin", "superadmin"] },
    ],
  },
  {
    id: "settings",
    title: "Settings",
    items: [
      { href: "/admin", label: "Admin", icon: Shield, roles: ["superadmin"] },
      { href: "/admin/team", label: "My Team", icon: UsersRound, roles: ["admin"] },
      { href: "/dashboard/profile", label: "Profile", icon: UserCircle },
    ],
  },
];

/**
 * The one link to highlight. The longest match wins, so /dashboard/profile
 * lights up Profile and not Dashboard as well.
 */
export function activeHref(pathname: string, items: NavItem[]): string | null {
  return items
    .map((item) => item.href)
    .filter((href) => pathname === href || pathname.startsWith(href + "/"))
    .reduce<string | null>(
      (best, href) => (best && best.length >= href.length ? best : href),
      null
    );
}
