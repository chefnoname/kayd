-- ============================================================
-- Demo data for the organisation named exactly 'Test'
-- (admin login kaydtest@gmail.com): one month of history,
-- 1 November 2026 to 30 November 2026 inclusive (UTC business dates).
--
-- Run in the Supabase SQL editor as the default "postgres" role, AFTER
-- migrations 001-023 (it also runs unchanged after 024). One transaction:
-- if anything fails, nothing changes.
--
-- RE-RUNNABLE: it first deletes every row of the Test organisation's business
-- data (agents, agent deposits, rates, P/L history, collection companies,
-- HQ collections, regional offices and pickups, individual deposits and their
-- movements, end-of-day closes), including anything typed in by hand, then
-- seeds again. Running it twice gives the same result. It never touches
-- another organisation, the organisations / staff_users / auth rows (apart
-- from the Test organisation's bank details and session timeout), or the two
-- log tables.
--
-- DETERMINISTIC: no random(); every figure comes from the plan tables below.
--
-- HOW IT WORKS
--   The P/L triggers (migrations 021-023) read the state at the moment of each
--   insert (the agent's balance, its latest deposit, the rate for the date), so
--   the month is replayed in order: for each day, the morning rate entry, then
--   that day's events in time order with their historical created_at, applying
--   each change exactly as the app does:
--     rate gate         rate_entries insert + daily_rates upsert (gbp_to_usd =
--                       receive rate; re-entry later in the day updates it)
--     dashboard visit   daily_balances row for the day (opening = yesterday's
--                       closing, cash in safe = closing = opening)
--     agent deposit     agent_deposits insert at daily_rates.gbp_to_usd,
--                       rate_type 'receive', usd = round(gbp x rate, 2),
--                       new balance = round(balance - usd, 2); then agents
--                       balance_usd / last_agent_deposit / updated_at
--     edit agent        balance_usd raised by hand (agent sent money out);
--                       does not move the basis rate or last_agent_deposit
--     log collection    collection_pickups insert, office cash_held_gbp and
--                       last_collection_date updated
--     HQ collection     cit_collections insert with that moment's receive rate
--     deposits page     individual_deposits insert (held); releases inserted
--                       as individual_deposit_movements after the same checks
--                       release_individual_deposit() makes (that function needs
--                       current_org_id()/auth.uid(), which are NULL here); the
--                       020 triggers recompute balance_usd and mark the deposit
--                       released when a release brings it to zero
--     close day         daily_balances update, figures as the End of day page
--                       computes them (expected = opening + cash in safe +
--                       collections - agent debt in GBP)
--   Balance-change trigger: agent_pl_on_balance_change refreshes the snapshot
--   for the CURRENT date (now()), not the replayed one. During the replay of
--   1-29 Nov there is no rate entry yet for today's date, so it writes nothing;
--   on 30 Nov it refreshes 30 Nov, which is also the replayed day. The deposit
--   trigger refreshes the replayed date but before the balance update (the app
--   updates the agent in a second request), so after the last event of each
--   replayed day the script calls refresh_agent_pl_snapshot(agent, day) for
--   every agent: that leaves each day's snapshot as the app would have left it
--   (end-of-day state), and the next day's chain builds on it.
--
-- ACTIVITY LOG: the log_activity triggers are switched OFF for the duration of
-- this script (and switched back on at the end, in the same transaction), so
-- nothing is written to activity_log. Left on, they would stamp every seeded
-- row (and every delete on a re-run) with now() and no actor, so the console
-- would show some 300 "unknown person" changes all made today, growing with each
-- run, and activity_log is append-only so they could never be removed. The
-- seeded rows are not staff actions, so an empty log is the honest record.
-- Disabling a trigger needs table ownership and holds a lock that blocks
-- writes (not reads) to those tables, for every organisation, until commit
-- (a few seconds).
-- ============================================================

begin;

-- ------------------------------------------------------------
-- Plan tables (dropped at commit)
-- ------------------------------------------------------------

-- Receive rate per day, set every morning; 18 Nov re-entered after lunch.
-- Send rate = receive - spread (spread 0.0130-0.0170, deterministic).
create temp table _seed_rates (day int, at time, receive_rate numeric(12,6)) on commit drop;
insert into _seed_rates (day, at, receive_rate)
select d, time '08:30' + make_interval(mins => (d * 7) % 25), r
  from (values
    ( 1, 1.2874), ( 2, 1.2851), ( 3, 1.2902), ( 4, 1.2938), ( 5, 1.2915),
    ( 6, 1.2967), ( 7, 1.2989), ( 8, 1.2972), ( 9, 1.3015), (10, 1.3048),
    (11, 1.3006), (12, 1.2961), (13, 1.2924), (14, 1.2893), (15, 1.2867),
    (16, 1.2819), (17, 1.2786), (18, 1.2742), (19, 1.2834), (20, 1.2871),
    (21, 1.2856), (22, 1.2903), (23, 1.2947), (24, 1.2925), (25, 1.2978),
    (26, 1.3021), (27, 1.3064), (28, 1.3037), (29, 1.3082), (30, 1.3105)
  ) v(d, r);
insert into _seed_rates values (18, time '13:15', 1.2808);

create temp table _seed_companies (k text, name text, created_at timestamptz) on commit drop;
insert into _seed_companies values
  ('NG', 'Northgate Secure Transit',  '2026-09-22 10:12:00+00'),
  ('IB', 'Ironbridge Cash Logistics', '2026-09-22 10:14:00+00'),
  ('MD', 'Meridian Cash Services',    '2026-10-06 14:40:00+00');

-- Fictional agents. Opening balance is the balance at 1 Nov (owed from
-- October); NULL = worked out so that the planned deposits clear it exactly.
create temp table _seed_agents (
  k text, name text, city text, phone text, opening numeric(14,2),
  status text, company_k text, created_at timestamptz, updated_at timestamptz
) on commit drop;
insert into _seed_agents values
  ('A1', 'Abdirahman Yusuf Farah', 'Mogadishu', '+252 61 555 0142', 14250.00, 'active',   'NG', '2026-09-24 11:05:00+00', '2026-10-30 16:10:00+00'),
  ('A2', 'Hodan Ali Warsame',      'Hargeisa',  '+252 63 555 0187', 6480.00,  'active',   'IB', '2026-09-24 11:20:00+00', '2026-10-29 12:40:00+00'),
  ('A3', 'Mustafe Jama Hirsi',     'Garowe',    '+252 90 555 0123', 3920.00,  'active',   null, '2026-09-29 09:45:00+00', '2026-10-27 15:05:00+00'),
  ('A4', 'Sahra Abdi Nur',         'Nairobi',   '+254 712 555 064', 8150.00,  'active',   'MD', '2026-10-06 14:55:00+00', '2026-10-31 11:30:00+00'),
  ('A5', 'Liban Osman Duale',      'Bosaso',    '+252 90 555 0178', 2760.00,  'active',   null, '2026-10-08 10:30:00+00', '2026-10-28 14:15:00+00'),
  ('A6', 'Faadumo Hassan Gedi',    'Kismayo',   '+252 61 555 0119', null,     'active',   null, '2026-10-12 13:00:00+00', '2026-10-30 10:20:00+00'),
  ('A7', 'Bashir Mohamud Elmi',    'Djibouti',  '+253 77 555 091',  5300.00,  'active',   'NG', '2026-10-13 15:25:00+00', '2026-10-31 09:50:00+00'),
  ('A8', 'Ayaan Ibrahim Samatar',  'Jigjiga',   '+251 915 555 027', 0.00,     'inactive', null, '2026-09-30 12:10:00+00', '2026-10-28 17:45:00+00');

-- Agent deposits (cash received from agents), GBP as typed at the counter.
create temp table _seed_agent_deposits (day int, at time, agent_k text, gbp numeric(14,2), notes text) on commit drop;
insert into _seed_agent_deposits values
  ( 1, '12:15', 'A2', 1200.00, null),
  ( 1, '15:30', 'A6', 1000.00, null),
  ( 2, '10:20', 'A1', 2500.00, 'Cash brought in by the agent''s cousin'),
  ( 2, '14:50', 'A4', 2200.00, null),
  ( 3, '09:55', 'A3', 1000.00, null),
  ( 3, '16:05', 'A7', 1300.00, null),
  ( 4, '11:30', 'A5',  800.00, null),
  ( 5, '15:40', 'A2',  900.00, null),
  ( 6, '11:05', 'A1', 1800.00, null),
  ( 7, '10:30', 'A4', 1500.00, null),
  ( 8, '12:40', 'A6', 1200.00, null),
  ( 9, '10:50', 'A7',  900.00, null),
  (10, '14:25', 'A3',  700.00, null),
  (11, '10:05', 'A2', 2000.00, 'Part payment against the 9 Nov transfers'),
  (12, '13:20', 'A5',  600.00, null),
  (13, '14:10', 'A1', 3000.00, 'Part payment, balance to follow next week'),
  (14, '10:40', 'A3',  300.00, 'Small top-up payment'),
  (14, '12:00', 'A4', 1000.00, null),
  (15, '11:15', 'A6',  800.00, null),
  (16, '09:45', 'A7',  700.00, null),
  (16, '13:30', 'A2', 1100.00, null),
  (18, '09:20', 'A4', 1800.00, 'Paid before the rate was updated'),
  (18, '15:10', 'A3',  500.00, null),
  (19, '10:45', 'A1', 1500.00, null),
  (19, '15:25', 'A2',  400.00, 'Paid by the agent''s brother on her behalf'),
  (20, '13:40', 'A7',  500.00, null),
  (21, '12:20', 'A4',  500.00, null),
  (21, '14:00', 'A6',  550.00, 'Final payment, account cleared'),
  (22, '11:50', 'A2',  750.00, null),
  (24, '14:15', 'A4', 1200.00, null),
  (25, '10:10', 'A5', 1000.00, null),
  (26, '13:05', 'A3',  400.00, null),
  (27, '11:20', 'A1', 2000.00, 'Paid in two bundles, counted twice'),
  (27, '16:30', 'A7', 1000.00, null),
  (28, '10:35', 'A2',  600.00, null),
  (29, '11:40', 'A4',  800.00, null),
  (29, '16:10', 'A7',  900.00, null),
  (30, '10:25', 'A5',  700.00, null);

-- Balance raised by hand on the Agents page (the office sent money through
-- the agent). The new balance = current balance + add_usd.
create temp table _seed_balance_edits (day int, at time, agent_k text, add_usd numeric(14,2)) on commit drop;
insert into _seed_balance_edits values
  ( 9, '16:20', 'A2', 3200.00),
  (12, '15:30', 'A1', 6500.00),
  (17, '16:45', 'A4', 4000.00),
  (24, '15:50', 'A5', 2500.00),
  (25, '16:00', 'A1', 4800.00),
  (26, '15:15', 'A7', 3000.00);

create temp table _seed_offices (k text, name text, cash_held numeric(14,2), created_at timestamptz) on commit drop;
insert into _seed_offices values
  ('BHM', 'Birmingham', 41500.00, '2026-09-22 10:30:00+00'),
  ('BRS', 'Bristol',    24800.00, '2026-09-22 10:34:00+00'),
  ('LEI', 'Leicester',  18300.00, '2026-10-06 15:05:00+00'),
  ('MAN', 'Manchester', 26750.00, '2026-10-06 15:08:00+00');

-- Cash collected from the regional offices. confirmed = receipt confirmed
-- the next morning; the last two are still outstanding.
create temp table _seed_pickups (day int, at time, office_k text, gbp numeric(14,2), company_k text, driver text, confirmed boolean) on commit drop;
insert into _seed_pickups values
  ( 2, '11:40', 'BHM', 4850.00, 'NG', 'Gary Holt',     true),
  ( 3, '13:15', 'BRS', 3650.00, 'IB', 'Priya Sandhu',  true),
  ( 4, '12:05', 'LEI', 2900.00, 'MD', 'Kwame Mensah',  true),
  ( 5, '14:20', 'MAN', 4400.00, 'NG', 'Dean Fletcher', true),
  ( 6, '11:35', 'BHM', 5200.00, 'NG', 'Gary Holt',     true),
  ( 9, '13:45', 'BRS', 3420.00, 'IB', 'Priya Sandhu',  true),
  (10, '11:50', 'BHM', 4475.00, 'MD', 'Tom Whitfield', true),
  (11, '12:30', 'LEI', 3350.00, 'MD', 'Kwame Mensah',  true),
  (12, '14:05', 'MAN', 4750.00, 'NG', 'Dean Fletcher', true),
  (14, '11:25', 'BHM', 5600.00, 'NG', 'Gary Holt',     true),
  (15, '13:10', 'BRS', 3980.00, 'IB', 'Priya Sandhu',  true),
  (18, '12:15', 'LEI', 2780.00, 'MD', 'Kwame Mensah',  true),
  (19, '11:45', 'BHM', 4980.00, 'NG', 'Gary Holt',     true),
  (20, '14:30', 'MAN', 4180.00, 'IB', 'Priya Sandhu',  true),
  (21, '13:20', 'BRS', 3275.00, 'IB', 'Priya Sandhu',  true),
  (23, '11:30', 'BHM', 5150.00, 'MD', 'Tom Whitfield', true),
  (24, '12:40', 'LEI', 3125.00, 'MD', 'Kwame Mensah',  true),
  (26, '14:10', 'MAN', 4525.00, 'NG', 'Dean Fletcher', true),
  (27, '11:55', 'BHM', 4620.00, 'NG', 'Gary Holt',     false),
  (28, '13:35', 'BRS', 3710.00, 'IB', 'Priya Sandhu',  false);

-- HQ collections (cash-in-transit). The receive rate stored on each row is
-- the latest one entered for that day at that moment, as the form pre-fills.
create temp table _seed_cit (day int, at time, company_k text, office_k text, amount_usd numeric(14,2), hq_sale_rate numeric(12,6), brought_to_hq boolean, courier_notes text) on commit drop;
insert into _seed_cit values
  ( 3, '15:20', 'NG', 'BHM', 18500.00, 1.2965, true,  'Northgate - ref NG-2026-311'),
  ( 5, '16:10', 'IB', 'MAN', 12000.00, 1.2880, false, 'Held in the Manchester safe until the next Ironbridge run'),
  ( 8, '14:35', 'MD', 'LEI',  9750.00, 1.3040, true,  null),
  (10, '15:55', 'NG', 'BRS', 15200.00, 1.3110, true,  'Northgate - ref NG-2026-334'),
  (13, '16:25', 'IB', 'BHM', 21000.00, 1.2890, true,  'Ironbridge - ref IB-7781'),
  (16, '15:05', 'MD', 'MAN', 11400.00, 1.2795, true,  null),
  (19, '14:50', 'NG', 'LEI',  8600.00, 1.2890, true,  null),
  (21, '16:15', 'IB', 'BRS', 13250.00, 1.2930, false, 'Courier delayed by traffic, brought in on Monday'),
  (24, '16:40', 'MD', 'BHM', 17800.00, 1.2905, true,  'Meridian - ref MCS-20-0915'),
  (26, '15:35', 'NG', 'MAN', 10900.00, 1.3085, true,  null),
  (28, '14:55', 'IB', 'LEI',  7450.00, 1.3010, true,  null),
  (29, '15:25', 'MD', 'BRS', 14600.00, 1.3150, true,  'Meridian - ref MCS-20-0961');

-- Individual deposits (customer money held for them). Fictional holders.
create temp table _seed_ind (k text, holder text, amount_usd numeric(14,2), day int, at time, location text, notes text) on commit drop;
insert into _seed_ind values
  ('D01', 'Maryan Abdullahi Roble', 3000.00,  2, '10:40', 'London office',     null),
  ('D02', 'Guled Ahmed Shire',      5500.00,  3, '11:25', 'London office',     'Will collect in instalments'),
  ('D03', 'Ikran Mohamed Aden',     1200.00,  4, '14:50', 'Birmingham office', null),
  ('D04', 'Abdikarim Said Musse',   8000.00,  6, '12:10', 'London office',     'Money for family wedding costs'),
  ('D05', 'Nimco Hussein Warsame',  2250.00,  7, '13:35', 'London office',     'Savings for a trip, customer will collect in January'),
  ('D06', 'Yasin Abdi Farah',       4000.00,  9, '11:55', 'Bristol office',    null),
  ('D07', 'Hibo Mahad Ismail',       650.00, 11, '15:20', 'London office',     null),
  ('D08', 'Khalid Osman Jibril',   10000.00, 14, '10:15', 'London office',     'Deposit towards a house purchase'),
  ('D09', 'Sagal Yusuf Dirie',      1800.00, 17, '14:40', 'Birmingham office', null),
  ('D10', 'Omar Ali Gure',          3500.00, 20, '12:35', 'London office',     'Customer abroad until 10 December'),
  ('D11', 'Deeqa Farah Abdi',       2700.00, 24, '11:05', 'Manchester office', null),
  ('D12', 'Mohamed Hassan Kahin',   5000.00, 27, '13:50', 'London office',     null);

create temp table _seed_releases (dep_k text, day int, at time, amount_usd numeric(14,2), released_to text, note text) on commit drop;
insert into _seed_releases values
  ('D02', 10, '15:30', 2000.00, 'Guled Ahmed Shire',          'First instalment'),
  ('D02', 20, '11:10', 1500.00, 'Amran Guled (daughter)',     'Collected with ID, agreed by phone with the holder'),
  ('D03', 12, '13:40', 1200.00, 'Ikran Mohamed Aden',         null),
  ('D04', 13, '10:55', 2500.00, 'Abdikarim Said Musse',       'Venue payment'),
  ('D04', 19, '14:20', 2500.00, 'Abdikarim Said Musse',       'Catering'),
  ('D04', 27, '12:45', 1000.00, 'Faisal Abdikarim (son)',     'Collected with ID'),
  ('D06', 16, '11:35', 1500.00, 'Yasin Abdi Farah',           'First instalment'),
  ('D06', 25, '15:05', 2500.00, 'Yasin Abdi Farah',           'Remaining balance'),
  ('D08', 22, '12:25', 4000.00, 'Khalid Osman Jibril',        'Solicitor''s fees'),
  ('D09', 23, '10:30', 1800.00, 'Sagal Yusuf Dirie',          null),
  ('D11', 29, '14:15', 1000.00, 'Deeqa Farah Abdi',           'Part refund agreed by phone');

-- Days closed with a discrepancy (counted - expected, GBP) and the reason.
create temp table _seed_eod_discrepancies (day int, discrepancy numeric(14,2), reason text) on commit drop;
insert into _seed_eod_discrepancies values
  ( 9, -35.00, 'Short by £35.00 after recount. Suspected change given in error, flagged to the manager.'),
  (22,  12.50, 'Over by £12.50. Customer left without the change; held for them in the safe.');

-- ------------------------------------------------------------
-- Replay
-- ------------------------------------------------------------
do $$
declare
  c_org_name   constant text := 'Test';
  c_admin      constant text := 'kaydtest@gmail.com';
  c_month      constant date := date '2026-11-01';
  c_last_day   constant int  := 30;
  c_open_gbp   constant numeric(14,2) := 46250.00;  -- cash carried over from October
  c_sys_limit  constant numeric(14,2) := 75000.00;

  v_org        uuid;
  v_admin      uuid;
  v_n          int;
  v_day        date;
  v_d          int;
  v_ts         timestamptz;
  ev           record;
  t            record;
  v_rate       numeric;
  v_send       numeric;
  v_bal        numeric(14,2);
  v_usd        numeric(14,2);
  v_new        numeric(14,2);
  v_receipt    int := 300;
  v_dep        public.individual_deposits;
  v_prev_close numeric(14,2);
  v_open       numeric(14,2);
  v_coll       numeric(14,2);
  v_debt_usd   numeric(14,2);
  v_debt_gbp   numeric(14,2);
  v_disc       numeric(14,2);
  v_reason     text;
  v_close      numeric(14,2);
  v_safe       numeric(14,2);
  v_cash       numeric(14,2);
  v_rec_rate   numeric;
  v_log_tables text[] := array[
    'agents', 'agent_deposits', 'rate_entries', 'daily_rates', 'cit_collections',
    'collection_pickups', 'regional_offices', 'individual_deposits',
    'individual_deposit_movements', 'daily_balances'
  ];
  v_disabled   text[] := '{}';
  v_modes      text[] := '{}';
  v_mode       "char";
  i            int;
begin
  -- ---- 1. Organisation and admin -------------------------------------------
  select count(*) into v_n from public.organisations where name = c_org_name;
  if v_n <> 1 then
    raise exception 'Expected exactly one organisation named %, found %', c_org_name, v_n;
  end if;
  select id into v_org from public.organisations where name = c_org_name;

  select count(*) into v_n from auth.users where lower(email) = lower(c_admin);
  if v_n <> 1 then
    raise exception 'Expected exactly one auth user %, found %', c_admin, v_n;
  end if;
  select u.id into v_admin from auth.users u where lower(u.email) = lower(c_admin);
  if not exists (
    select 1 from public.staff_users s where s.id = v_admin and s.organisation_id = v_org
  ) then
    raise exception '% is not a staff member of organisation %', c_admin, c_org_name;
  end if;
  if not exists (select 1 from public.staff_users s where s.id = v_admin and s.role = 'admin') then
    raise notice '% is not an admin of %; seeding anyway', c_admin, c_org_name;
  end if;

  -- ---- 2. Activity log triggers off (restored at the end) ------------------
  for i in 1 .. array_length(v_log_tables, 1) loop
    select tg.tgenabled into v_mode
      from pg_trigger tg
     where tg.tgrelid = to_regclass('public.' || v_log_tables[i])
       and tg.tgname = 'log_activity'
       and not tg.tgisinternal;
    if found and v_mode <> 'D' then
      execute format('alter table public.%I disable trigger log_activity', v_log_tables[i]);
      v_disabled := v_disabled || v_log_tables[i];
      v_modes := v_modes || v_mode::text;
    end if;
  end loop;

  -- ---- 3. Remove this organisation's existing data (FK-safe order) ---------
  -- P/L history first; then rates, so the deposit-delete trigger (which
  -- refreshes today's snapshot) finds no rate and writes nothing back.
  delete from public.agent_pl_snapshots          where organisation_id = v_org;
  delete from public.agent_pl_realised           where organisation_id = v_org;
  delete from public.rate_entries                where organisation_id = v_org;
  delete from public.daily_rates                 where organisation_id = v_org;
  delete from public.agent_deposits              where organisation_id = v_org;  -- RESTRICT to agents
  delete from public.agents                      where organisation_id = v_org;
  delete from public.cit_collections             where organisation_id = v_org;
  delete from public.collection_pickups          where organisation_id = v_org;  -- RESTRICT to offices
  delete from public.regional_offices            where organisation_id = v_org;
  delete from public.collection_companies        where organisation_id = v_org;
  delete from public.individual_deposit_movements where organisation_id = v_org;
  delete from public.individual_deposits         where organisation_id = v_org;
  delete from public.daily_balances              where organisation_id = v_org;
  delete from public.agent_pl_snapshots          where organisation_id = v_org;  -- belt and braces

  -- ---- 4. Organisation settings --------------------------------------------
  update public.organisations
     set bank_name = 'Barclays Business',
         sort_code = '20-00-00',
         account_number = '55501234',
         session_timeout_minutes = 60
   where id = v_org;

  -- ---- 5. Set-up rows that existed before November -------------------------
  create temp table _seed_ids (kind text, k text, id uuid) on commit drop;

  insert into public.collection_companies (organisation_id, name, created_at)
  select v_org, c.name, c.created_at from _seed_companies c;
  insert into _seed_ids
  select 'company', c.k, cc.id
    from _seed_companies c
    join public.collection_companies cc on cc.organisation_id = v_org and cc.name = c.name;

  insert into public.regional_offices (organisation_id, name, cash_held_gbp, created_at)
  select v_org, o.name, o.cash_held, o.created_at from _seed_offices o;
  insert into _seed_ids
  select 'office', o.k, ro.id
    from _seed_offices o
    join public.regional_offices ro on ro.organisation_id = v_org and ro.name = o.name;

  -- Faadumo (A6): opening balance = exactly what her planned deposits pay, so
  -- the last one clears it to 0.00.
  update _seed_agents a
     set opening = (
       select sum(round(p.gbp * r.receive_rate, 2))
         from _seed_agent_deposits p
         cross join lateral (
           select sr.receive_rate from _seed_rates sr
            where sr.day = p.day and sr.at <= p.at
            order by sr.at desc limit 1
         ) r
        where p.agent_k = a.k)
   where a.opening is null;

  for t in select * from _seed_agents order by created_at loop
    insert into public.agents
      (organisation_id, name, city, phone, balance_usd, last_agent_deposit, status,
       collection_company_id, created_at, updated_at)
    values
      (v_org, t.name, t.city, t.phone, t.opening, null, t.status,
       (select id from _seed_ids where kind = 'company' and k = t.company_k),
       t.created_at, t.updated_at);
  end loop;
  insert into _seed_ids
  select 'agent', a.k, ag.id
    from _seed_agents a
    join public.agents ag on ag.organisation_id = v_org and ag.name = a.name;

  -- ---- 6. Day-by-day replay -------------------------------------------------
  v_prev_close := c_open_gbp;

  for v_d in 1 .. c_last_day loop
    v_day := c_month + (v_d - 1);

    for ev in
      select * from (
        select 1 as ord, r.at, 'rate' as kind, null::text as k, r.receive_rate as num, null::int as seq
          from _seed_rates r where r.day = v_d
        union all
        -- first dashboard visit, just after the rate gate
        select 2, min(r.at) + interval '2 minutes', 'day_open', null, null, null
          from _seed_rates r where r.day = v_d
        union all
        select 3, p.at, 'agent_deposit', p.agent_k, p.gbp, null
          from _seed_agent_deposits p where p.day = v_d
        union all
        select 3, e.at, 'balance_edit', e.agent_k, e.add_usd, null
          from _seed_balance_edits e where e.day = v_d
        union all
        select 3, p.at, 'pickup', p.office_k, p.gbp, null
          from _seed_pickups p where p.day = v_d
        union all
        select 3, c.at, 'cit', c.office_k, c.amount_usd, null
          from _seed_cit c where c.day = v_d
        union all
        select 3, i.at, 'ind_deposit', i.k, i.amount_usd, null
          from _seed_ind i where i.day = v_d
        union all
        select 3, rl.at, 'release', rl.dep_k, rl.amount_usd, null
          from _seed_releases rl where rl.day = v_d
        union all
        -- close the day (not today: 30 Nov is left open)
        select 4, time '18:20' + make_interval(mins => (v_d % 6) * 7), 'day_close', null, null, null
         where v_d < c_last_day
      ) x
      order by x.at, x.ord, x.kind, x.k
    loop
      v_ts := (v_day + ev.at) at time zone 'UTC';

      if ev.kind = 'rate' then
        -- Rate gate: audit row + daily_rates upsert (gbp_to_usd = receive rate)
        v_send := ev.num - (0.0130 + 0.0010 * (v_d % 5));
        insert into public.rate_entries
          (organisation_id, date, send_rate, receive_rate, submitted_by, created_at)
        values (v_org, v_day, v_send, ev.num, v_admin, v_ts);
        insert into public.daily_rates (organisation_id, date, gbp_to_usd, set_by, set_at)
        values (v_org, v_day, ev.num, v_admin, v_ts)
        on conflict (organisation_id, date) do update
          set gbp_to_usd = excluded.gbp_to_usd, set_by = excluded.set_by, set_at = excluded.set_at;

      elsif ev.kind = 'day_open' then
        -- Dashboard creates today's balance row from yesterday's closing
        insert into public.daily_balances
          (organisation_id, date, opening_gbp, cash_in_safe_gbp, closing_gbp, created_at, updated_at)
        values (v_org, v_day, v_prev_close, v_prev_close, v_prev_close, v_ts, v_ts);

      elsif ev.kind = 'agent_deposit' then
        select gbp_to_usd into v_rate
          from public.daily_rates where organisation_id = v_org and date = v_day;
        select a.balance_usd into v_bal
          from public.agents a
         where a.id = (select id from _seed_ids where kind = 'agent' and k = ev.k)
         for update;
        v_usd := round(ev.num * v_rate, 2);
        v_new := round(v_bal - v_usd, 2);
        if v_new < 0 then
          raise exception 'Plan error: % would overpay on day % (balance %, paying %)', ev.k, v_d, v_bal, v_usd;
        end if;
        v_receipt := v_receipt + 1;
        insert into public.agent_deposits
          (organisation_id, agent_id, date, amount_received_gbp, rate_used, rate_type,
           amount_usd_equivalent, new_agent_balance_usd, receipt_number, recorded_by,
           notes, created_at)
        select v_org, s.id, v_day, ev.num, v_rate, 'receive',
               v_usd, v_new, 'R-2026-' || lpad(v_receipt::text, 4, '0'), v_admin,
               (select p.notes from _seed_agent_deposits p
                 where p.day = v_d and p.at = ev.at and p.agent_k = ev.k),
               v_ts
          from _seed_ids s where s.kind = 'agent' and s.k = ev.k;
        -- second request in the app: the agent's balance
        update public.agents
           set balance_usd = v_new, last_agent_deposit = v_day, updated_at = v_ts
         where id = (select id from _seed_ids where kind = 'agent' and k = ev.k);

      elsif ev.kind = 'balance_edit' then
        update public.agents
           set balance_usd = round(balance_usd + ev.num, 2), updated_at = v_ts
         where id = (select id from _seed_ids where kind = 'agent' and k = ev.k);

      elsif ev.kind = 'pickup' then
        select p.* into t from _seed_pickups p
         where p.day = v_d and p.at = ev.at and p.office_k = ev.k;
        select ro.cash_held_gbp into v_cash
          from public.regional_offices ro
         where ro.id = (select id from _seed_ids where kind = 'office' and k = ev.k)
         for update;
        if ev.num > v_cash + 0.005 then
          raise exception 'Plan error: pickup % on day % exceeds cash held %', ev.k, v_d, v_cash;
        end if;
        insert into public.collection_pickups
          (organisation_id, office_id, amount_gbp, date, collected_by_name,
           collection_company_id, created_by, created_at,
           receipt_status, receipt_confirmed_at, receipt_confirmed_by)
        values
          (v_org, (select id from _seed_ids where kind = 'office' and k = ev.k), ev.num, v_day,
           t.driver, (select id from _seed_ids where kind = 'company' and k = t.company_k),
           v_admin, v_ts,
           case when t.confirmed then 'received' end,
           case when t.confirmed then ((v_day + 1) + time '09:40') at time zone 'UTC' end,
           case when t.confirmed then v_admin end);
        update public.regional_offices
           set cash_held_gbp = round(v_cash - ev.num, 2), last_collection_date = v_day
         where id = (select id from _seed_ids where kind = 'office' and k = ev.k);

      elsif ev.kind = 'cit' then
        select c.* into t from _seed_cit c
         where c.day = v_d and c.at = ev.at and c.office_k = ev.k;
        select r.receive_rate into v_rec_rate
          from public.rate_entries r
         where r.organisation_id = v_org and r.date = v_day
         order by r.created_at desc, r.id desc limit 1;
        insert into public.cit_collections
          (organisation_id, date, company_id, company_name, hq_sale_rate, receive_rate,
           amount_usd, branch_office_id, branch_name, brought_to_hq, courier_notes,
           logged_by, created_at)
        select v_org, v_day, co.id, sc.name, t.hq_sale_rate, v_rec_rate,
               t.amount_usd, ofc.id, so.name, t.brought_to_hq, t.courier_notes,
               v_admin, v_ts
          from _seed_ids co
          join _seed_companies sc on sc.k = co.k
          cross join _seed_ids ofc
          join _seed_offices so on so.k = ofc.k
         where co.kind = 'company' and co.k = t.company_k
           and ofc.kind = 'office' and ofc.k = t.office_k;

      elsif ev.kind = 'ind_deposit' then
        select i.* into t from _seed_ind i where i.k = ev.k;
        insert into public.individual_deposits
          (organisation_id, holder_name, amount_usd, date_received, location, notes,
           status, created_by, created_at)
        values
          (v_org, t.holder, t.amount_usd, v_day, t.location, t.notes, 'held', v_admin, v_ts);
        insert into _seed_ids
        select 'ind', ev.k, d.id from public.individual_deposits d
         where d.organisation_id = v_org and d.holder_name = t.holder and d.created_at = v_ts;

      elsif ev.kind = 'release' then
        select rl.* into t from _seed_releases rl
         where rl.day = v_d and rl.at = ev.at and rl.dep_k = ev.k;
        -- the checks release_individual_deposit() makes, on a locked row
        select d.* into v_dep
          from public.individual_deposits d
         where d.id = (select id from _seed_ids where kind = 'ind' and k = ev.k)
           and d.organisation_id = v_org
         for update;
        if not found then
          raise exception 'Plan error: deposit % not found', ev.k;
        end if;
        if v_dep.status = 'released' or v_dep.balance_usd <= 0 then
          raise exception 'Plan error: deposit % already fully released', ev.k;
        end if;
        if round(t.amount_usd, 2) <= 0 or round(t.amount_usd, 2) > v_dep.balance_usd then
          raise exception 'Plan error: release % of % is more than the balance %', t.amount_usd, ev.k, v_dep.balance_usd;
        end if;
        if nullif(btrim(coalesce(t.released_to, '')), '') is null then
          raise exception 'Plan error: release of % has no "released to"', ev.k;
        end if;
        insert into public.individual_deposit_movements
          (organisation_id, deposit_id, kind, amount_usd, released_to, note,
           occurred_at, created_by, created_at)
        values
          (v_org, v_dep.id, 'release', round(t.amount_usd, 2), btrim(t.released_to),
           nullif(btrim(coalesce(t.note, '')), ''), v_ts, v_admin, v_ts);

      elsif ev.kind = 'day_close' then
        -- End of day page: figures at closing time
        select coalesce(sum(amount_received_gbp), 0) into v_coll
          from public.agent_deposits where organisation_id = v_org and date = v_day;
        select coalesce(sum(balance_usd), 0) into v_debt_usd
          from public.agents where organisation_id = v_org and status = 'active';
        select gbp_to_usd into v_rate
          from public.daily_rates where organisation_id = v_org and date = v_day;
        v_debt_gbp := round(v_debt_usd / v_rate, 2);
        select opening_gbp into v_open
          from public.daily_balances where organisation_id = v_org and date = v_day;

        v_disc := 0; v_reason := null;
        select e.discrepancy, e.reason into v_disc, v_reason
          from _seed_eod_discrepancies e where e.day = v_d;
        v_disc := coalesce(v_disc, 0);

        -- Counted cash: opening + a quarter of the day's takings + a daily
        -- swing of up to +-£900 (cash paid out / banked), to the penny.
        v_close := round(v_open + v_coll * 0.25
                         + ((v_d * 7907) % 1801) - 900 + ((v_d * 53) % 100) / 100.0, 2);
        -- Cash in safe as staff entered it on the dashboard during the day, so
        -- that expected (opening + safe + collections - debt) = counted - discrepancy.
        v_safe := (v_close - v_disc) - v_open - v_coll + v_debt_gbp;
        if v_safe < 0 then
          raise exception 'Plan error: negative cash in safe on day %', v_d;
        end if;

        update public.daily_balances
           set system_limit_usd      = c_sys_limit,
               cash_in_safe_gbp      = v_safe,
               closing_gbp           = v_close,
               collections_today_gbp = v_coll,
               total_agent_debt_gbp  = v_debt_gbp,
               discrepancy           = v_disc,
               is_closed             = true,
               notes                 = v_reason,
               closed_at             = v_ts,
               closed_by             = v_admin,
               updated_at            = v_ts
         where organisation_id = v_org and date = v_day;
        v_prev_close := v_close;
      end if;
    end loop;

    -- End of the replayed day: every agent's snapshot reflects the day's
    -- final balance and latest deposit, as the app's own last refresh would.
    perform public.refresh_agent_pl_snapshot(a.id, v_day)
       from public.agents a where a.organisation_id = v_org;
  end loop;

  -- 30 Nov is left open; the dashboard has set the system limit this morning.
  update public.daily_balances set system_limit_usd = c_sys_limit
   where organisation_id = v_org and date = c_month + (c_last_day - 1);

  -- ---- 7. Activity log triggers back on, exactly as they were --------------
  for i in 1 .. coalesce(array_length(v_disabled, 1), 0) loop
    execute format(
      'alter table public.%I %s trigger log_activity',
      v_disabled[i],
      case v_modes[i] when 'A' then 'enable always' when 'R' then 'enable replica' else 'enable' end
    );
  end loop;

  -- ---- 8. Self-checks (any failure rolls everything back) ------------------
  if exists (select 1 from public.activity_log
              where organisation_id = v_org and created_at = now()) then
    raise exception 'Self-check: activity_log rows were written';
  end if;
  if exists (
    select 1 from pg_trigger tg
     where tg.tgname = 'log_activity' and tg.tgenabled = 'D'
       and tg.tgrelid::regclass::text = any (
         select 'public.' || x from unnest(v_disabled) x
         union all select x from unnest(v_disabled) x)
  ) then
    raise exception 'Self-check: a log_activity trigger is still disabled';
  end if;
  if exists (
    select 1 from public.individual_deposits d
     where d.organisation_id = v_org
       and d.balance_usd <> d.amount_usd - coalesce((
             select sum(m.amount_usd) from public.individual_deposit_movements m
              where m.deposit_id = d.id and m.kind = 'release'), 0)
  ) then
    raise exception 'Self-check: an individual deposit balance does not match its releases';
  end if;
  if (select count(*) from public.agent_pl_realised where organisation_id = v_org)
     <> (select count(*) from public.agent_deposits where organisation_id = v_org) then
    raise exception 'Self-check: agent_pl_realised is not one row per agent deposit';
  end if;

  raise notice 'Seeded %: % agents, % agent deposits, % rate entries, % snapshots, % HQ collections, % pickups, % individual deposits, % releases, % day closes',
    c_org_name,
    (select count(*) from public.agents where organisation_id = v_org),
    (select count(*) from public.agent_deposits where organisation_id = v_org),
    (select count(*) from public.rate_entries where organisation_id = v_org),
    (select count(*) from public.agent_pl_snapshots where organisation_id = v_org),
    (select count(*) from public.cit_collections where organisation_id = v_org),
    (select count(*) from public.collection_pickups where organisation_id = v_org),
    (select count(*) from public.individual_deposits where organisation_id = v_org),
    (select count(*) from public.individual_deposit_movements where organisation_id = v_org),
    (select count(*) from public.daily_balances where organisation_id = v_org and is_closed);
end
$$;

commit;

-- ============================================================
-- VERIFICATION QUERIES (read-only; not run by this script)
-- Used on a throwaway local Postgres with migrations 001-023, the Test org,
-- and a second organisation with its own data, seeding twice. Query 2 run
-- before and after the seed must give the same fingerprint; query 3 must give
-- the same fingerprint after every run; every "bad_*" column must be 0.
-- Expected counts (query 1): agents 8, agent_deposits 38, rate_entries 31,
-- daily_rates 30, agent_pl_snapshots 192, agent_pl_realised 38,
-- collection_companies 3, cit_collections 12, regional_offices 4,
-- collection_pickups 20, individual_deposits 12, individual_deposit_movements 11,
-- daily_balances 30 (29 closed, 30 Nov open); activity_log unchanged.
-- ============================================================
--
-- == 1. Test org row counts
-- select 'agents' t, count(*) from public.agents where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'agent_deposits', count(*) from public.agent_deposits where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'rate_entries', count(*) from public.rate_entries where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'daily_rates', count(*) from public.daily_rates where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'agent_pl_snapshots', count(*) from public.agent_pl_snapshots where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'agent_pl_realised', count(*) from public.agent_pl_realised where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'collection_companies', count(*) from public.collection_companies where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'cit_collections', count(*) from public.cit_collections where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'regional_offices', count(*) from public.regional_offices where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'collection_pickups', count(*) from public.collection_pickups where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'individual_deposits', count(*) from public.individual_deposits where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'individual_deposit_movements', count(*) from public.individual_deposit_movements where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'daily_balances', count(*) from public.daily_balances where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'activity_log (Test)', count(*) from public.activity_log where organisation_id = (select id from public.organisations where name = 'Test')
-- union all select 'activity_log (all)', count(*) from public.activity_log
-- union all select 'kayd_access_log (all)', count(*) from public.kayd_access_log;
--
-- == 2. Fingerprint of everything OUTSIDE the Test organisation: run before and after, must be equal
-- select md5(string_agg(x, '|' order by x)) as other_org_fingerprint from (
--   select 'ag'||a::text x from public.agents a where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'ad'||d::text from public.agent_deposits d where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 're'||r::text from public.rate_entries r where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'dr'||r::text from public.daily_rates r where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'ps'||s::text from public.agent_pl_snapshots s where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'pr'||s::text from public.agent_pl_realised s where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'cc'||s::text from public.collection_companies s where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'ci'||s::text from public.cit_collections s where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'ro'||s::text from public.regional_offices s where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'cp'||s::text from public.collection_pickups s where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'id'||s::text from public.individual_deposits s where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'im'||s::text from public.individual_deposit_movements s where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'db'||s::text from public.daily_balances s where organisation_id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'or'||s::text from public.organisations s where id is distinct from (select id from public.organisations where name = 'Test')
--   union all select 'su'||s::text from public.staff_users s
-- ) z;
--
-- == 3. Test org content fingerprint (ids and now()-stamped columns left out; must be equal across runs)
-- select md5(string_agg(x, '|' order by x)) as test_content_fingerprint from (
--   select concat_ws(',', 'ag', name, city, phone, balance_usd, last_agent_deposit, status, created_at, updated_at,
--          (select name from public.collection_companies c where c.id = a.collection_company_id)) x
--     from public.agents a where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'ad', (select name from public.agents a where a.id = d.agent_id), date, amount_received_gbp,
--          rate_used, rate_type, amount_usd_equivalent, new_agent_balance_usd, receipt_number, notes, created_at)
--     from public.agent_deposits d where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 're', date, send_rate, receive_rate, created_at) from public.rate_entries where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'dr', date, gbp_to_usd, set_at) from public.daily_rates where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'ps', (select name from public.agents a where a.id = s.agent_id), business_date, receive_rate,
--          basis_rate, balance_usd, unrealised_pl, previous_date, previous_unrealised_pl, locked_in_since_previous, change_pl)
--     from public.agent_pl_snapshots s where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'pr', (select receipt_number from public.agent_deposits d where d.id = x.deposit_id), business_date,
--          paid_at, amount_paid_usd, basis_rate, payment_rate, balance_before_usd, balance_after_usd, realised_pl, carried_pl, locked_in_pl, backfilled)
--     from public.agent_pl_realised x where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'ci', date, company_name, hq_sale_rate, receive_rate, amount_usd, branch_name, brought_to_hq, courier_notes, created_at)
--     from public.cit_collections where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'ro', name, cash_held_gbp, last_collection_date, created_at) from public.regional_offices where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'cp', (select name from public.regional_offices o where o.id = p.office_id), amount_gbp, date,
--          collected_by_name, receipt_status, receipt_confirmed_at, created_at) from public.collection_pickups p where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'id', holder_name, amount_usd, balance_usd, date_received, location, notes, status, released_at, released_to, created_at)
--     from public.individual_deposits where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'im', (select holder_name from public.individual_deposits d where d.id = m.deposit_id), kind, amount_usd,
--          released_to, note, occurred_at, created_at) from public.individual_deposit_movements m where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'db', date, opening_gbp, system_limit_usd, cash_in_safe_gbp, total_agent_debt_gbp, collections_today_gbp,
--          closing_gbp, is_closed, discrepancy, notes, closed_at, created_at, updated_at) from public.daily_balances where organisation_id = (select id from public.organisations where name = 'Test')
--   union all select concat_ws(',', 'or', bank_name, sort_code, account_number, session_timeout_minutes) from public.organisations where id = (select id from public.organisations where name = 'Test')
-- ) z;
--
-- == 4. Individual deposits: balance = amount - releases, status agrees (expect 0 bad rows)
-- select count(*) filter (where d.balance_usd <> d.amount_usd - coalesce(r.rel, 0)) as bad_balance,
--        count(*) filter (where (d.status = 'released') <> (d.balance_usd = 0)) as bad_status,
--        count(*) filter (where d.status = 'held' and coalesce(r.n, 0) = 0) as held,
--        count(*) filter (where d.status = 'held' and r.n > 0) as part_released,
--        count(*) filter (where d.status = 'released') as released
--   from public.individual_deposits d
--   left join (select deposit_id, sum(amount_usd) rel, count(*) n from public.individual_deposit_movements
--               where kind = 'release' group by 1) r on r.deposit_id = d.id
--  where d.organisation_id = (select id from public.organisations where name = 'Test');
--
-- == 5. Agents: final balance vs last deposit, and hand edits found between deposits
-- select a.name, a.status, a.balance_usd, a.last_agent_deposit, ld.date as last_dep_date, ld.new_agent_balance_usd as last_dep_new_bal,
--        a.balance_usd - coalesce(ld.new_agent_balance_usd, a.balance_usd) as raised_since_last_deposit
--   from public.agents a
--   left join lateral (select * from public.agent_deposits d where d.agent_id = a.id order by created_at desc limit 1) ld on true
--  where a.organisation_id = (select id from public.organisations where name = 'Test') order by a.name;
-- select a.name, d.date, d.receipt_number,
--        (d.new_agent_balance_usd + d.amount_usd_equivalent) - lag(d.new_agent_balance_usd) over w as raised_by_hand_before_this_deposit
--   from public.agent_deposits d join public.agents a on a.id = d.agent_id
--  where d.organisation_id = (select id from public.organisations where name = 'Test')
-- window w as (partition by d.agent_id order by d.created_at)
-- order by a.name, d.created_at;
--
-- == 6. agent_deposits arithmetic (expect 0)
-- select count(*) filter (where d.amount_usd_equivalent <> round(d.amount_received_gbp * d.rate_used, 2)) bad_usd,
--        count(*) filter (where d.rate_used <> dr.gbp_to_usd and d.created_at >= dr.set_at) bad_rate_vs_daily_rates,
--        count(*) filter (where d.rate_used <> (select r.receive_rate from public.rate_entries r where r.organisation_id = d.organisation_id
--                           and r.date = d.date and r.created_at <= d.created_at order by r.created_at desc limit 1)) bad_rate_at_time,
--        count(*) filter (where d.new_agent_balance_usd < 0) negative
--   from public.agent_deposits d join public.daily_rates dr on dr.organisation_id = d.organisation_id and dr.date = d.date
--  where d.organisation_id = (select id from public.organisations where name = 'Test');
--
-- == 7. agent_pl_realised: one per deposit, realised + carried = locked in, same derivation as the trigger (expect 0s)
-- select (select count(*) from public.agent_deposits where organisation_id = (select id from public.organisations where name = 'Test')) deposits,
--        count(*) realised_rows,
--        count(*) filter (where realised_pl + carried_pl <> locked_in_pl) bad_sum,
--        count(*) filter (where backfilled) backfilled,
--        count(*) filter (where locked_in_pl <> coalesce(public.agent_rate_pl(payment_rate, basis_rate, balance_before_usd), 0)
--                            or realised_pl <> coalesce(public.agent_rate_pl(payment_rate, basis_rate, least(amount_paid_usd, balance_before_usd)), 0)) bad_formula,
--        count(*) filter (where basis_rate is distinct from (select p.rate_used from public.agent_deposits p where p.agent_id = x.agent_id
--                           and p.id <> x.deposit_id and p.created_at <= x.paid_at order by p.created_at desc, p.id desc limit 1)) bad_basis,
--        count(*) filter (where realised_pl > 0) gains, count(*) filter (where realised_pl < 0) losses,
--        sum(realised_pl) total_realised, sum(locked_in_pl) total_locked_in
--   from public.agent_pl_realised x where organisation_id = (select id from public.organisations where name = 'Test');
--
-- == 8. Snapshots per agent (contiguous = count equals the span)
-- select a.name, count(*) n, min(business_date), max(business_date), count(*) = max(business_date) - min(business_date) + 1 as contiguous,
--        count(*) filter (where change_pl is null) first_rows
--   from public.agent_pl_snapshots s join public.agents a on a.id = s.agent_id
--  where s.organisation_id = (select id from public.organisations where name = 'Test') group by a.name order by a.name;
--
-- == 9. Snapshot chain and inputs (expect all 0)
-- with s as (
--   select s.*, lag(business_date) over w lag_date, lag(unrealised_pl) over w lag_pl
--     from public.agent_pl_snapshots s where organisation_id = (select id from public.organisations where name = 'Test')
--   window w as (partition by agent_id order by business_date)
-- )
-- select count(*) filter (where previous_date is distinct from lag_date) bad_prev_date,
--        count(*) filter (where previous_unrealised_pl is distinct from lag_pl) bad_prev_pl,
--        count(*) filter (where locked_in_since_previous <> case when lag_date is null then 0 else coalesce((
--               select sum(x.locked_in_pl) from public.agent_pl_realised x where x.agent_id = s.agent_id
--                  and x.business_date > s.lag_date and x.business_date <= s.business_date and not x.backfilled), 0) end) bad_locked,
--        count(*) filter (where change_pl is distinct from case when lag_date is null then null
--                         else unrealised_pl - lag_pl + locked_in_since_previous end) bad_change,
--        count(*) filter (where unrealised_pl <> coalesce(public.agent_rate_pl(receive_rate, basis_rate, balance_usd), 0)) bad_unrealised,
--        count(*) filter (where receive_rate <> (select r.receive_rate from public.rate_entries r where r.organisation_id = s.organisation_id
--                           and r.date = s.business_date order by r.created_at desc limit 1)) bad_day_rate,
--        count(*) filter (where basis_deposit_id is distinct from (select d.id from public.agent_deposits d where d.agent_id = s.agent_id
--                           and d.created_at < (s.business_date + 1)::timestamp at time zone 'UTC' order by d.created_at desc limit 1)) bad_basis_end_of_day,
--        count(*) filter (where business_date = date '2026-11-30'
--                           and balance_usd <> (select a.balance_usd from public.agents a where a.id = s.agent_id)) bad_balance_30_nov
--   from s;
--
-- == 10. Headline P/L on 30 Nov: (balance / basis) x (rate - basis) vs stored snapshot
-- select a.name, a.balance_usd, ld.rate_used basis, r.receive_rate rate_30,
--        round(a.balance_usd / ld.rate_used * (r.receive_rate - ld.rate_used), 2) headline,
--        s.unrealised_pl snapshot, s.change_pl change_today,
--        round(a.balance_usd / ld.rate_used * (r.receive_rate - ld.rate_used), 2) = s.unrealised_pl as matches
--   from public.agents a
--   join lateral (select * from public.agent_deposits d where d.agent_id = a.id order by created_at desc limit 1) ld on true
--   join lateral (select * from public.rate_entries r where r.organisation_id = a.organisation_id and r.date = date '2026-11-30'
--                 order by created_at desc limit 1) r on true
--   left join public.agent_pl_snapshots s on s.agent_id = a.id and s.business_date = date '2026-11-30'
--  where a.organisation_id = (select id from public.organisations where name = 'Test') and a.balance_usd > 0 order by a.name;
--
-- == 11. End-of-day rows (expect 29 closed + 30 Nov open, 0 bad)
-- with b as (select b.*, lag(closing_gbp) over (order by date) prev_close from public.daily_balances b where organisation_id = (select id from public.organisations where name = 'Test'))
-- select count(*) filter (where is_closed) closed, count(*) filter (where not is_closed) open,
--        max(date) filter (where not is_closed) open_day,
--        count(*) filter (where prev_close is not null and opening_gbp <> prev_close) bad_opening,
--        count(*) filter (where is_closed and collections_today_gbp <> coalesce((select sum(amount_received_gbp) from public.agent_deposits d
--                           where d.organisation_id = b.organisation_id and d.date = b.date), 0)) bad_collections,
--        count(*) filter (where is_closed and discrepancy <> closing_gbp - (opening_gbp + cash_in_safe_gbp + collections_today_gbp - total_agent_debt_gbp)) bad_discrepancy,
--        count(*) filter (where discrepancy <> 0) with_discrepancy,
--        count(*) filter (where discrepancy <> 0 and notes is null) discrepancy_without_reason,
--        count(*) filter (where is_closed and (closed_by is null or closed_at is null)) missing_closed_by,
--        min(cash_in_safe_gbp) min_safe, min(closing_gbp) min_close, max(closing_gbp) max_close
--   from b;
--
-- == 12. Rates: one per day, daily_rates = latest entry, send < receive
-- select count(distinct date) days, count(*) entries, min(receive_rate), max(receive_rate),
--        count(*) filter (where send_rate >= receive_rate) bad_send,
--        (select count(*) from public.daily_rates dr where dr.organisation_id = (select id from public.organisations where name = 'Test') and dr.gbp_to_usd <> (select r.receive_rate from public.rate_entries r
--           where r.organisation_id = dr.organisation_id and r.date = dr.date order by r.created_at desc limit 1)) bad_daily_rates
--   from public.rate_entries where organisation_id = (select id from public.organisations where name = 'Test');
--
-- == 13. HQ collections P/L and pickups
-- select date, branch_name, amount_usd, receive_rate, hq_sale_rate, brought_to_hq,
--        public.agent_rate_pl(hq_sale_rate, receive_rate, amount_usd) as pl
--   from public.cit_collections where organisation_id = (select id from public.organisations where name = 'Test') order by date;
-- select o.name, o.cash_held_gbp, o.last_collection_date, count(p.*) pickups,
--        count(*) filter (where p.receipt_status is null) outstanding
--   from public.regional_offices o left join public.collection_pickups p on p.office_id = o.id
--  where o.organisation_id = (select id from public.organisations where name = 'Test') group by 1,2,3 order by 1;
--
-- == 14. Triggers left disabled anywhere (expect none)
-- select tgrelid::regclass, tgname, tgenabled from pg_trigger where not tgisinternal and tgenabled <> 'O';
--
-- == 15. FK / check constraints still valid on all rows (re-validated)
-- select conrelid::regclass, conname from pg_constraint c
--  where connamespace = 'public'::regnamespace and contype in ('c','f') and not convalidated;
