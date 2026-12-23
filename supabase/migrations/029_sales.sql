-- 029_sales.sql
--
-- sales: pounds collected from agents that the office then sells, sending the
-- money on (to Somalia) and getting dollars back. Pounds out, dollars in, at
-- the rate the sale was made at. That rate is typed in on every sale and has
-- nothing to do with rate_entries / daily_rates or with payouts.rate.
--
-- Safe to run more than once. Run BEFORE deploying the matching app version:
-- End of Day and the dashboard read this table.

begin;

create table if not exists public.sales (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  sent_to         text not null
                  check (sent_to = btrim(sent_to) and char_length(sent_to) between 1 and 120),
  amount_gbp      numeric(14, 2) not null check (amount_gbp > 0),
  rate            numeric(12, 6) not null check (rate > 0),
  -- Worked out by the database so the two sides always agree.
  amount_usd      numeric(14, 2) not null
                  generated always as (round(amount_gbp * rate, 2)) stored,
  date            date not null,
  notes           text check (char_length(notes) <= 500),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists sales_org_date_idx
  on public.sales (organisation_id, date desc);

alter table public.sales enable row level security;

drop policy if exists "org_all_sales" on public.sales;
create policy "org_all_sales" on public.sales
  for all to authenticated
  using (organisation_id = public.current_org_id())
  with check (organisation_id = public.current_org_id());

-- Signed-in users only. RLS does not cover TRUNCATE.
revoke all on public.sales from anon, authenticated;
grant select, insert, update, delete on public.sales to authenticated;
grant all on public.sales to service_role;

drop trigger if exists log_activity on public.sales;
create trigger log_activity
  after insert or update or delete on public.sales
  for each row execute function public.log_activity();

notify pgrst, 'reload schema';

commit;
