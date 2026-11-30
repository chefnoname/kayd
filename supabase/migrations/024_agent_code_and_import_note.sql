-- 024_agent_code_and_import_note.sql
--
-- Agent codes and import questions, for the first spreadsheet import of agents
-- (branchName + branchCode).
--
-- • agents.code         the agent's branch code, e.g. UKGLW. Optional. Unique
--                       within an organisation when set.
-- • agents.import_note  a short question recorded at import time ("No city
--                       given. Which city is this agent in?"). Shown to staff
--                       next to the agent until someone clears it.
-- • agents.city         no longer required: some imported agents have no known
--                       city. The app shows "—" for a missing city.
--
-- Agents are hard-deleted (migration 011 dropped deleted_at / deleted_by), so
-- the unique index only needs to skip rows without a code. A deleted agent's
-- code is free to reuse straight away because the row is gone.
--
-- Nothing else depends on city being set: no RLS policy, trigger or SQL
-- function reads agents.city. log_activity() stores whole rows as jsonb, so
-- the two new columns are logged on insert/update/delete with no change, and
-- editing only the code or the note is recorded as an "Agent edited" event.
--
-- Safe to run more than once.

begin;

alter table public.agents add column if not exists code text;
alter table public.agents add column if not exists import_note text;

alter table public.agents alter column city drop not null;

-- One agent per code per organisation. Codes are compared exactly as stored
-- (the import keeps them exactly as written in the spreadsheet).
create unique index if not exists agents_org_code_key
  on public.agents (organisation_id, code)
  where code is not null;

comment on column public.agents.code is
  'Branch code, e.g. UKGLW. Optional; unique per organisation when set.';
comment on column public.agents.import_note is
  'Short question recorded when the agent was imported. Shown to staff until cleared.';
comment on column public.agents.city is
  'City the agent is in. Optional: some imported agents have no known city.';

commit;
