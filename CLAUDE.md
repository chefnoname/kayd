# Kayd — Claude Code Context

## What is Kayd?
Multi-tenant hawala/remittance SaaS for head-office staff.
Deployed at `kayd.live` on Vercel.

## Tech Stack
- **Framework:** Next.js 14, App Router, TypeScript (strict)
- **Auth + DB:** Supabase (Auth with PKCE flow + PostgreSQL)
- **UI:** shadcn/ui primitives + CSS Modules — **no Tailwind utility classes in components**
- **Deployment:** Vercel

## Env Vars (critical)
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — this is the anon key, renamed
- `SUPABASE_SERVICE_ROLE_KEY` — server-only, never expose to browser

## Project Structure
```
app/
  (auth)/          — login, signup, set-password, verify-email
  (dashboard)/     — all authenticated pages (layout with sidebar)
  api/admin/       — server API routes (invite, deactivate, change-role, reset-password, users)
  api/console/     — Kayd Console actions (one POST route), /me, activity CSV export
  console/         — Kayd Console: internal pages for Kayd staff only (see below)
  auth/callback/   — Supabase auth callback
components/
  ui/              — shadcn primitives (button, card, dialog, input, table, etc.)
  admin/           — team management components
  agents/          — agent CRUD
  agent-deposits/  — settlement/deposit forms
  dashboard/       — dashboard cards and widgets
  deposits/        — individual deposit management
  eod/             — end-of-day reconciliation
  expenses/        — monthly money in and out (admins only: it holds salaries)
  layout/          — AppHeader, Sidebar (links and their groups live in nav.ts)
  locations/       — regional office management
  payouts/         — customer payouts, each with its own typed-in rate
  sales/           — Sales Transactions: collected pounds sold on for dollars
  setup/           — daily rate input
  shared/          — cross-cutting (PageHeader, AccessDeniedToast, AuthBoundary, kaydGridTheme for AG Grid)
  console/         — Kayd Console client components (tables are AG Grid: ConsoleGrid.tsx, loaded via grids.tsx)
lib/
  supabase.ts      — browser client (PKCE, cookie storage adapter)
  supabase-admin.ts — service role client (server-only)
  org.ts           — org helper
  console/         — console server helpers (staff check, access log), queries, activity text,
                     attention.ts (Overview list + health), rows.ts (grid rows, formatted on the server)
  session-reset.ts — resetToPath(): hard reload that drops all cached client state
  pages.ts         — pages Kayd can switch off per organisation (organisations.hidden_pages)
  utils.ts         — generic utils
middleware.ts      — auth guard, role gating, daily-rate redirect
scripts/add-kayd-staff.mjs — creates a Kayd staff account (npm run console:add-staff); then run kayd_add_master
supabase/migrations/ — numbered SQL migrations (001–033)
styles/theme.css   — CSS custom properties for theming
```

## Database & Multi-Tenancy

### Key tables
`organisations`, `staff_users`, `daily_rates`, `agents`, `settlements`,
`individual_deposits`, `collection_pickups`, `regional_offices`, `daily_balances`,
`expenses`, `payouts`, `sales`

### Rates
- `rate_entries` holds the day's send and receive rates. Agent deposits convert at the **send**
  rate (`rate_used`); Rate P/L, HQ Collections and the £/$ display switch use the **receive** rate.
- `agent_deposits.pl_basis_rate` keeps the day's receive rate on a send-rate deposit so Rate P/L
  stays like for like. The database fills it in; read `coalesce(pl_basis_rate, rate_used)`.
- `payouts.rate` is typed in per payout and has nothing to do with the daily rates.
  A payout is pounds out and dollars in. `sales.rate` works the same way.

### End of Day
- Expected closing counts real pounds only: opening + collections − payouts − sales (`lib/cash-day.ts`).
  Opening is the last closed day's closing plus everything recorded since.
- Agent balances are never part of that total. A negative `agents.balance_usd` means the agent
  has paid in more than they owed; show it as "Agents in credit" without a minus sign.

### RLS rules (CRITICAL — read before writing ANY SQL)
- Every data table has `organisation_id` column
- All RLS policies use `public.current_org_id()` — a `SECURITY DEFINER` function
  that reads `staff_users.organisation_id` for `auth.uid()`
- **NEVER** do direct `staff_users` lookups inside RLS policies — causes infinite recursion
- The function is named `current_org_id()` in code (was `get_my_org_id()` originally)

### Signup flow
1. Public signup → trigger `handle_new_user()` auto-creates an org, sets role = `admin`
2. Admin invite → the invite route (service role) adds a `staff_invites` row and passes its id as `invite_id` → trigger uses up the row, copies its org, forces role = `staff`
3. Never trust `raw_user_meta_data` for an org or a role: whoever signs up can write it. The trigger refuses `organisation_id` / `invited_by` there

### Changing `staff_users`
- The browser can only update a person's own `name`, `email` and `last_active_at` (column grants + `own_update_staff_users`).
  Roles, status, locks and removals go through server routes with the service role. A new column people edit themselves needs its own grant.

### Roles
- `admin` — full access, can invite staff, manage team
- `staff` — operational access, no team management
- `superadmin` — legacy, grants access to `/admin` root

## Kayd Console (internal admin)
- For Kayd only. Only master accounts can sign in; any other `kayd_staff` row is refused. Kayd staff are NOT client staff: they have `app_metadata.kayd_staff = true`
  (only the service role can set it), a row in `kayd_staff`, and no organisation.
  `handle_new_user()` skips them. Staff are checked server-side on every page and API call.
- Pages: Overview (`/console`, what needs attention), Organisations, People, Activity log, Subscriptions, Search.
  Tables are AG Grid with the shared theme; load grids with next/dynamic so other routes ship none.
  Small uppercase labels (`.label`) are one or two words and never wrap.
- Console actions also create an organisation with its first admin (`create_org`), invite a person
  (`invite_person`: same `staff_invites` route as a client admin, then promoted if admin) and switch
  pages off (`set_pages`). Switched-off pages vanish from the client's menu and show a notice
  (`HiddenPageGate`); the data is not locked. A new switchable page goes in `lib/pages.ts`.
- `CONSOLE_HOST` (e.g. `console.kayd.live`): when set, `/console` only answers on that host and
  is 404 everywhere else. Unset locally, so use `localhost:3000/console`.
- Money amounts are hidden by default. "Show amounts" needs a written reason, lasts 15 minutes,
  and is a `kayd_access_log` row with `expires_at`.
- A **master account** (`kayd_staff.is_master`; `select kayd_add_master('email')` and
  `kayd_remove_master('email')`, which refuses the last one) can open any organisation from its console page and work in the
  normal app as that client's admin. Opening writes an `opened_account` row to `kayd_access_log`, and
  `kayd_master_access()` reads that row, so there is no access without a log line. It ends on
  "Close account" or after 8 hours. `current_org_id()` / `current_user_role()` answer for it.
- Opening a client must not change their records. The dashboard creates the day's balance and rate for
  client logins only; the master gets an unsaved day (`lib/daily-balance.ts`) until they edit it.
- The master has no `staff_users` row: client code gets its org from `getOrganisationId()` and its
  role from `useMasterAccess()`; API routes use `getCaller()` and must call `logMasterChange()`
  before a service-role write. New data tables need the `log_kayd_change` trigger (see 030), and a
  column that references `staff_users` needs `clear_kayd_staff_ref`.
- Locking a person or suspending an org makes `current_org_id()` return NULL for them, so RLS
  hides everything; middleware signs them out via `my_account_state()`.
- `activity_log` and `kayd_access_log` are append-only (triggers reject update/delete/truncate).
  `activity_log` is filled by the `log_activity()` trigger on money and setup tables.
  Both are Kayd's own records: clients can't read either.
- Exceptions to the organisation_id rule: `kayd_staff` has none (platform-level), and the two log
  tables keep `organisation_id` without a foreign key so history outlives a deleted org.

## Conventions

### Code style
- CSS Modules for all styling (`.module.css` files colocated with components)
- shadcn/ui components in `components/ui/` — do not modify these
- Feature components grouped by domain in `components/{domain}/`
- Each feature domain has its own `types.ts`

### Supabase client usage
- Browser/client components: `createClient()` from `lib/supabase.ts`
- Server API routes needing elevated access: `createAdminClient()` from `lib/supabase-admin.ts`
- Middleware: inline `createServerClient` from `@supabase/ssr`

### Migrations
- Numbered sequentially: `001_`, `002_`, etc.
- Run in Supabase SQL editor before deploying
- Always add `organisation_id` to new tables
- Always add org-scoped RLS policies using `current_org_id()`

## Anti-Patterns — DO NOT
- Use Tailwind utility classes in components (CSS Modules only)
- Reference `staff_users` directly in RLS policies
- Use `NEXT_PUBLIC_SUPABASE_ANON_KEY` — it's `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- Expose `SUPABASE_SERVICE_ROLE_KEY` to client-side code
- Skip `organisation_id` on new tables
- Modify `components/ui/*` shadcn primitives
- Create tables without RLS enabled
