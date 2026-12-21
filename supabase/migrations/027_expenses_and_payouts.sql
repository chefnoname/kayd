-- 027_expenses_and_payouts.sql
--
--   1. expenses   money in and out of the business that Kayd does not already
--                 record elsewhere: rent, utility bills, salaries, other
--                 income. Pounds. ADMINS ONLY, because it holds salaries.
--   2. payouts    cash paid out to customers: reference, name, location,
--                 amount and the office's own rate, typed in on every payout.
--                 That rate has nothing to do with rate_entries / daily_rates.
--   3. Both are written to the activity log.
--
-- Safe to run more than once. Run BEFORE deploying the matching app version.

begin;

-- ------------------------------------------------------------
-- 1. Expenses
-- ------------------------------------------------------------
create table if not exists public.expenses (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  direction       text not null check (direction in ('in', 'out')),
  category        text not null
                  check (category = btrim(category) and char_length(category) between 1 and 60),
  description     text check (char_length(description) <= 500),
  amount_gbp      numeric(14, 2) not null check (amount_gbp > 0),
  date            date not null,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists expenses_org_date_idx
  on public.expenses (organisation_id, date desc);

alter table public.expenses enable row level security;

drop policy if exists "org_admin_all_expenses" on public.expenses;
create policy "org_admin_all_expenses" on public.expenses
  for all to authenticated
  using (
    organisation_id = public.current_org_id()
    and public.current_user_role() in ('admin', 'superadmin')
  )
  with check (
    organisation_id = public.current_org_id()
    and public.current_user_role() in ('admin', 'superadmin')
  );

-- ------------------------------------------------------------
-- 2. Payouts
--    amount is what staff typed, in `currency`; rate is US dollars per pound.
--    Both sides are worked out by the database so they always agree.
-- ------------------------------------------------------------
create table if not exists public.payouts (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  reference       text not null
                  check (reference = btrim(reference) and char_length(reference) between 1 and 60),
  customer_name   text not null
                  check (customer_name = btrim(customer_name) and char_length(customer_name) between 1 and 120),
  location        text not null
                  check (location = btrim(location) and char_length(location) between 1 and 120),
  amount          numeric(14, 2) not null check (amount > 0),
  currency        text not null check (currency in ('GBP', 'USD')),
  rate            numeric(12, 6) not null check (rate > 0),
  amount_gbp      numeric(14, 2) not null generated always as
                  (case when currency = 'GBP' then amount else round(amount / rate, 2) end) stored,
  amount_usd      numeric(14, 2) not null generated always as
                  (case when currency = 'USD' then amount else round(amount * rate, 2) end) stored,
  date            date not null,
  notes           text check (char_length(notes) <= 500),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists payouts_org_date_idx
  on public.payouts (organisation_id, date desc);

-- The same reference cannot be paid out twice.
create unique index if not exists payouts_org_reference_key
  on public.payouts (organisation_id, lower(reference));

alter table public.payouts enable row level security;

drop policy if exists "org_all_payouts" on public.payouts;
create policy "org_all_payouts" on public.payouts
  for all to authenticated
  using (organisation_id = public.current_org_id())
  with check (organisation_id = public.current_org_id());

-- ------------------------------------------------------------
-- Privileges: signed-in users only. RLS does not cover TRUNCATE.
-- ------------------------------------------------------------
revoke all on public.expenses, public.payouts from anon, authenticated;
grant select, insert, update, delete on public.expenses, public.payouts to authenticated;
grant all on public.expenses, public.payouts to service_role;

-- ------------------------------------------------------------
-- 3. Activity log
-- ------------------------------------------------------------
drop trigger if exists log_activity on public.expenses;
create trigger log_activity
  after insert or update or delete on public.expenses
  for each row execute function public.log_activity();

drop trigger if exists log_activity on public.payouts;
create trigger log_activity
  after insert or update or delete on public.payouts
  for each row execute function public.log_activity();

notify pgrst, 'reload schema';

commit;
