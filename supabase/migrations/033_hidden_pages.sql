-- ============================================================
-- 033: pages Kayd can switch off for one organisation
--
-- organisations.hidden_pages lists the pages that are off for a client
-- (keys from lib/pages.ts: deposits, payouts, sales, collections, expenses).
-- Empty means every page is on, so nothing changes for existing clients.
--
-- Clients can read their own organisation row (organisations_read_own) and
-- have no update policy on it, so only the Kayd Console (service role) can
-- change this. It hides pages and menu links; it is not a data lock.
--
-- Safe to run more than once.
-- ============================================================
begin;

alter table public.organisations
  add column if not exists hidden_pages text[] not null default '{}';

comment on column public.organisations.hidden_pages is
  'Pages switched off for this organisation by Kayd (keys in lib/pages.ts). Empty = all on.';

notify pgrst, 'reload schema';

commit;
