-- clickpay_agents_import.sql
--
-- One-off import of the 52 agents from CLICKPAY's spreadsheet (branchName,
-- branchCode) into the organisation named exactly "CLICKPAY's organisation".
-- Generated from the spreadsheet by a script; do not edit rows by hand.
--
-- Needs migration 024 (agents.code, agents.import_note, nullable city).
--
-- Rules agreed with the owner:
--   • name = branchName exactly as written; code = branchCode exactly as written.
--   • every row is a separate agent, including rows that share a name.
--   • city is set only when the whole name is a UK place name (copied as
--     written), or from the place word of the two street-style Bristol rows;
--     otherwise it is left empty.
--   • import_note holds the open question for each agent; staff clear it in
--     the app once it is answered.
--   • balance_usd 0, phone empty, status 'active'.
--
-- Idempotent: an agent whose code already exists in the organisation is
-- skipped, so running it again adds nothing. Runs in one transaction and
-- stops with an error unless exactly one organisation has that name.

begin;

do $$
declare
  v_org_count int;
  v_org uuid;
  v_inserted int;
begin
  select count(*), min(id::text)::uuid
    into v_org_count, v_org
    from public.organisations
   where name = 'CLICKPAY''s organisation';

  if v_org_count <> 1 then
    raise exception 'Expected exactly one organisation named "CLICKPAY''s organisation", found %', v_org_count;
  end if;

  insert into public.agents
    (organisation_id, code, name, city, import_note, phone, balance_usd, status)
  select v_org, v.code, v.name, v.city, v.import_note, null, 0, 'active'
    from (values
    ('UKGLW', 'Glasgow', 'Glasgow', 'Name is only a city. Is there a proper agent name?'),
    ('UKSHAB', 'LONDON', 'LONDON', 'Name is only a city, shared with 6 other agents. Is there a proper agent name?'),
    ('UKKENT', 'City Exchange Net LTD', null, 'No city given. Which city is this agent in?'),
    ('UKALII', 'stapleton road Bristol', 'Bristol', 'City taken from the name. Is that right?'),
    ('UKBMAX', 'LAWRENCE HILL BRISTOL', 'BRISTOL', 'City taken from the name. Is that right?'),
    ('UKLFB', 'UKLFB TAAJ SERVICES', null, 'Is Taaj Services a collection company these agents belong to, or part of the name? No city given. Which city is this agent in?'),
    ('UKMASR', 'Birmingham', 'Birmingham', 'Name is only a city, shared with 5 other agents. Is there a proper agent name?'),
    ('UKLRAG', 'LEICESTER', 'LEICESTER', 'Name is only a city. Is there a proper agent name?'),
    ('UKOSMM', 'BRISTOL', 'BRISTOL', 'Name is only a city, shared with 4 other agents. Is there a proper agent name?'),
    ('UKWMY', 'UKWMY TAAJ SERVICES', null, 'Is Taaj Services a collection company these agents belong to, or part of the name? No city given. Which city is this agent in?'),
    ('UKHABO', 'UKHABO', null, 'Name is the same as the code. What is the agent''s name? No city given. Which city is this agent in?'),
    ('UKDORE', 'Birmingham', 'Birmingham', 'Name is only a city, shared with 5 other agents. Is there a proper agent name?'),
    ('UKSKY', 'ABIB', null, 'No city given. Which city is this agent in?'),
    ('UKBARS', 'Bristol', 'Bristol', 'Name is only a city, shared with 4 other agents. Is there a proper agent name?'),
    ('UKMUYA', 'MANCHESTER', 'MANCHESTER', 'Name is only a city. Is there a proper agent name?'),
    ('UKWARM', 'Warsame', null, 'No city given. Which city is this agent in?'),
    ('UKYASS', 'global link', null, 'No city given. Which city is this agent in?'),
    ('UKLMAH', 'Mahad Maxamed', null, 'No city given. Which city is this agent in?'),
    ('UKLADA', 'Birmingham', 'Birmingham', 'Name is only a city, shared with 5 other agents. Is there a proper agent name?'),
    ('UKFAZ', 'BRISTOL', 'BRISTOL', 'Name is only a city, shared with 4 other agents. Is there a proper agent name?'),
    ('UKHAS', 'LONDON', 'LONDON', 'Name is only a city, shared with 6 other agents. Is there a proper agent name?'),
    ('UKLMI', 'Clickpay', null, 'Is this ClickPay''s own branch? Should it be listed as an agent? No city given. Which city is this agent in?'),
    ('UKADA', 'ADAM', null, 'No city given. Which city is this agent in?'),
    ('UKASH', 'AHMED SHUKE', null, 'No city given. Which city is this agent in?'),
    ('UKFATI', 'Fatima Abas', null, 'No city given. Which city is this agent in?'),
    ('UKGAAM', 'DAZ', null, 'No city given. Which city is this agent in?'),
    ('UKMSOM', 'SOMAL', null, 'No city given. Which city is this agent in?'),
    ('UKSALL', 'Birmingham', 'Birmingham', 'Name is only a city, shared with 5 other agents. Is there a proper agent name?'),
    ('UKLOON', 'LONDON', 'LONDON', 'Name is only a city, shared with 6 other agents. Is there a proper agent name?'),
    ('UKTOON', 'LONDON', 'LONDON', 'Name is only a city, shared with 6 other agents. Is there a proper agent name?'),
    ('UKQAA', 'Streatham', 'Streatham', 'Name is only a city. Is there a proper agent name?'),
    ('UKSHUK', 'BIRMINGHAM', 'BIRMINGHAM', 'Name is only a city, shared with 5 other agents. Is there a proper agent name?'),
    ('UKETON', 'EDMONTON', 'EDMONTON', 'Name is only a city. Is there a proper agent name?'),
    ('UKBRAN', 'BRANCH', null, 'No city given. Which city is this agent in?'),
    ('UKBATT', 'London', 'London', 'Name is only a city, shared with 6 other agents. Is there a proper agent name?'),
    ('UKWHCH', 'LONDON', 'LONDON', 'Name is only a city, shared with 6 other agents. Is there a proper agent name?'),
    ('UKHUDA', 'click cyber net', null, 'No city given. Which city is this agent in?'),
    ('UKBALM', 'BULHAM', null, 'No city given. Which city is this agent in?'),
    ('UKBASE', 'Bristol', 'Bristol', 'Name is only a city, shared with 4 other agents. Is there a proper agent name?'),
    ('UKWELL', 'ABDI NUR', null, 'No city given. Which city is this agent in?'),
    ('UKALTU', 'LONDON', 'LONDON', 'Name is only a city, shared with 6 other agents. Is there a proper agent name?'),
    ('UKBLOW', 'BRISTOL', 'BRISTOL', 'Name is only a city, shared with 4 other agents. Is there a proper agent name?'),
    ('UKBOLO', 'Bolton', 'Bolton', 'Name is only a city. Is there a proper agent name?'),
    ('UKBHAJ', 'BIRMINGHAM', 'BIRMINGHAM', 'Name is only a city, shared with 5 other agents. Is there a proper agent name?'),
    ('UKHABI', 'HABIB MR', null, 'No city given. Which city is this agent in?'),
    ('UKJAM', 'East', null, 'No city given. Which city is this agent in?'),
    ('UKILCO', 'KILCOS', null, 'No city given. Which city is this agent in?'),
    ('UKIFKA', 'IFKA', null, 'No city given. Which city is this agent in?'),
    ('UKSHAM', 'SAEED', null, 'No city given. Which city is this agent in?'),
    ('UKEAST', 'UKEAST', null, 'Name is the same as the code. What is the agent''s name? No city given. Which city is this agent in?'),
    ('UKALGA', 'GIBSON WAY', null, 'No city given. Which city is this agent in?'),
    ('UKJAMA', 'LECEISTER', 'LECEISTER', 'Spelling kept as written. Should this be Leicester? Name is only a city. Is there a proper agent name?')
    ) as v(code, name, city, import_note)
   where not exists (
     select 1 from public.agents a
      where a.organisation_id = v_org
        and a.code = v.code
   );

  get diagnostics v_inserted = row_count;
  raise notice 'CLICKPAY agents import: % new agent(s) added, % already there', v_inserted, 52 - v_inserted;
end$$;

commit;
