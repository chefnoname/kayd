-- 025_agent_table_columns.sql
--
-- The Agents table becomes a grid the client can arrange and extend:
--   1. agents.custom_values      values for the organisation's own columns
--   2. agent_custom_columns      the organisation's own columns ("Location", …)
--   3. agent_table_layouts       one shared column order / widths / hidden set per organisation
--   4. save_agents_table(p)      the only way to write 2 and 3, and the Agents
--                                table's single atomic "Save changes"
--
-- Safe to run more than once. Run in the Supabase SQL editor before deploying
-- the grid (the app falls back to the built-in columns until it has run).

begin;

-- ------------------------------------------------------------
-- 1. agents.custom_values: custom column id (text) -> text value
-- ------------------------------------------------------------
alter table public.agents
  add column if not exists custom_values jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'agents_custom_values_is_object'
       and conrelid = 'public.agents'::regclass
  ) then
    alter table public.agents
      add constraint agents_custom_values_is_object
      check (jsonb_typeof(custom_values) = 'object');
  end if;
end$$;

comment on column public.agents.custom_values is
  'Values of the organisation''s own Agents-table columns, keyed by agent_custom_columns.id. Written by save_agents_table().';

-- The agents log_activity trigger (migration 019) stores whole rows as jsonb,
-- so a changed custom value is logged like any other field change. Deleting a
-- column only touches (and logs) agents that had a value in it.

-- ------------------------------------------------------------
-- 2. agent_custom_columns
-- ------------------------------------------------------------
create table if not exists public.agent_custom_columns (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  label           text not null
                  check (label = btrim(label) and char_length(label) between 1 and 40),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index if not exists agent_custom_columns_org_label_key
  on public.agent_custom_columns (organisation_id, lower(label));

alter table public.agent_custom_columns enable row level security;

drop policy if exists "org_read_agent_custom_columns" on public.agent_custom_columns;
create policy "org_read_agent_custom_columns" on public.agent_custom_columns
  for select
  to authenticated
  using (organisation_id = public.current_org_id());

-- No write policies: columns change only through save_agents_table().
revoke all on public.agent_custom_columns from anon;
revoke insert, update, delete, truncate on public.agent_custom_columns from authenticated;
grant select on public.agent_custom_columns to authenticated;

-- Adding, renaming and deleting a column is setup data: log it.
do $$
begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.agent_custom_columns;
    create trigger log_activity
      after insert or update or delete on public.agent_custom_columns
      for each row execute function public.log_activity('updated_at');
  end if;
end$$;

-- ------------------------------------------------------------
-- 3. agent_table_layouts: one shared layout per organisation
--    (column ids: code, name, city, company, owes, pl, created, status,
--     and c:<agent_custom_columns.id>). Not logged: it is only presentation.
-- ------------------------------------------------------------
create table if not exists public.agent_table_layouts (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  column_order    jsonb not null default '[]'::jsonb check (jsonb_typeof(column_order) = 'array'),
  column_widths   jsonb not null default '{}'::jsonb check (jsonb_typeof(column_widths) = 'object'),
  hidden_columns  jsonb not null default '[]'::jsonb check (jsonb_typeof(hidden_columns) = 'array'),
  updated_by      uuid references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now()
);

alter table public.agent_table_layouts enable row level security;

drop policy if exists "org_read_agent_table_layouts" on public.agent_table_layouts;
create policy "org_read_agent_table_layouts" on public.agent_table_layouts
  for select
  to authenticated
  using (organisation_id = public.current_org_id());

revoke all on public.agent_table_layouts from anon;
revoke insert, update, delete, truncate on public.agent_table_layouts from authenticated;
grant select on public.agent_table_layouts to authenticated;

-- ------------------------------------------------------------
-- 4. save_agents_table(p): everything the Agents table staged, in one transaction
--
-- p = {
--   "columns": { "add":    [{"key": "new-1", "label": "Location"}],
--                "rename": [{"id": "<uuid>", "label": "Branch"}],
--                "delete": ["<uuid>"] },
--   "layout":  null | { "column_order": [...], "column_widths": {...}, "hidden_columns": [...] },
--   "agents":  [{ "id": "<uuid>",
--                 "set":    { "code"?, "name"?, "city"?, "import_note"? },
--                 "custom": { "<column uuid or new key>": "value" | null } }]
-- }
--
-- Who: anyone whose current_org_id() is set, i.e. the same people the
-- org_write_agents policy (migration 005) already lets update agents. Only
-- code, name, city, import_note and custom_values of the caller's own agents
-- can change; balance, status, organisation and everything else cannot.
-- Any problem raises and nothing at all is written.
-- ------------------------------------------------------------
create or replace function public.save_agents_table(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org      uuid := public.current_org_id();
  v_uid      uuid := auth.uid();
  v_builtins text[] := array['code', 'name', 'city', 'company', 'owes', 'pl', 'created', 'status'];
  v_keys     jsonb := '{}'::jsonb;   -- staged column key -> new uuid (text)
  v_rows     jsonb := '[]'::jsonb;   -- validated agent rows to write
  v_item     jsonb;
  v_id       uuid;
  v_key      text;
  v_label    text;
  v_agent    public.agents%rowtype;
  v_set      jsonb;
  v_field    text;
  v_val      jsonb;
  v_col      text;
  v_text     text;
  v_name     text;
  v_code     text;
  v_city     text;
  v_note     text;
  v_values   jsonb;
  v_who      text;
  v_dup      record;
  v_order    jsonb;
  v_widths   jsonb;
  v_hidden   jsonb;
  v_added    int := 0;
  v_renamed  int := 0;
  v_deleted  int := 0;
  v_updated  int := 0;
  v_layout   boolean := false;
begin
  if v_org is null then
    raise exception 'Not allowed: your account is not attached to an active organisation.'
      using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object'
     or exists (select 1 from jsonb_object_keys(p) k where k not in ('columns', 'layout', 'agents'))
     or jsonb_typeof(coalesce(p -> 'columns', '{}'::jsonb)) <> 'object'
     or jsonb_typeof(coalesce(p -> 'agents', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p -> 'columns' -> 'add', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p -> 'columns' -> 'rename', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p -> 'columns' -> 'delete', '[]'::jsonb)) <> 'array'
  then
    raise exception 'Invalid save request.' using errcode = '22023';
  end if;

  -- ── Columns: delete, then rename, then add (so a freed name can be reused) ──
  for v_item in select * from jsonb_array_elements(coalesce(p -> 'columns' -> 'delete', '[]'::jsonb)) loop
    v_id := (v_item #>> '{}')::uuid;
    delete from public.agent_custom_columns where id = v_id and organisation_id = v_org;
    if not found then
      raise exception 'A column you deleted no longer exists. Reload the page and try again.'
        using errcode = 'P0002';
    end if;
    update public.agents
       set custom_values = custom_values - v_id::text,
           updated_at = now()
     where organisation_id = v_org
       and custom_values ? v_id::text;
    v_deleted := v_deleted + 1;
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p -> 'columns' -> 'rename', '[]'::jsonb)) loop
    v_id := (v_item ->> 'id')::uuid;
    v_label := btrim(coalesce(v_item ->> 'label', ''));
    if char_length(v_label) not between 1 and 40 then
      raise exception 'Column name "%" must be 1 to 40 characters.', v_label using errcode = '22023';
    end if;
    if lower(v_label) = any (array['code', 'agent', 'city', 'company', 'owes', 'rate p/l', 'date added', 'status']) then
      raise exception '"%" is already a built-in column.', v_label using errcode = '22023';
    end if;
    if exists (select 1 from public.agent_custom_columns
                where organisation_id = v_org and lower(label) = lower(v_label) and id <> v_id) then
      raise exception 'There is already a column called "%".', v_label using errcode = '23505';
    end if;
    update public.agent_custom_columns
       set label = v_label, updated_at = now()
     where id = v_id and organisation_id = v_org;
    if not found then
      raise exception 'A column you renamed no longer exists. Reload the page and try again.'
        using errcode = 'P0002';
    end if;
    v_renamed := v_renamed + 1;
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p -> 'columns' -> 'add', '[]'::jsonb)) loop
    v_key := v_item ->> 'key';
    v_label := btrim(coalesce(v_item ->> 'label', ''));
    if v_key is null or v_key = '' or v_keys ? v_key then
      raise exception 'Invalid save request.' using errcode = '22023';
    end if;
    if char_length(v_label) not between 1 and 40 then
      raise exception 'Column name "%" must be 1 to 40 characters.', v_label using errcode = '22023';
    end if;
    if lower(v_label) = any (array['code', 'agent', 'city', 'company', 'owes', 'rate p/l', 'date added', 'status']) then
      raise exception '"%" is already a built-in column.', v_label using errcode = '22023';
    end if;
    if exists (select 1 from public.agent_custom_columns
                where organisation_id = v_org and lower(label) = lower(v_label)) then
      raise exception 'There is already a column called "%".', v_label using errcode = '23505';
    end if;
    insert into public.agent_custom_columns (organisation_id, label, created_by)
    values (v_org, v_label, v_uid)
    returning id into v_id;
    v_keys := v_keys || jsonb_build_object(v_key, v_id::text);
    v_added := v_added + 1;
  end loop;

  if (select count(*) from public.agent_custom_columns where organisation_id = v_org) > 10 then
    raise exception 'You can have at most 10 extra columns.' using errcode = '22023';
  end if;

  -- ── Agents: check every row first, write nothing until all are valid ──
  for v_item in select * from jsonb_array_elements(coalesce(p -> 'agents', '[]'::jsonb)) loop
    if jsonb_typeof(v_item) <> 'object'
       or exists (select 1 from jsonb_object_keys(v_item) k where k not in ('id', 'set', 'custom'))
       or jsonb_typeof(coalesce(v_item -> 'set', '{}'::jsonb)) <> 'object'
       or jsonb_typeof(coalesce(v_item -> 'custom', '{}'::jsonb)) <> 'object'
    then
      raise exception 'Invalid save request.' using errcode = '22023';
    end if;

    select * into v_agent
      from public.agents
     where id = (v_item ->> 'id')::uuid
       and organisation_id = v_org
       for update;
    if not found then
      raise exception 'Agent % was not found in your organisation. Nothing was saved.', v_item ->> 'id'
        using errcode = 'P0002';
    end if;
    v_who := case when v_agent.code is null then v_agent.name else v_agent.name || ' (' || v_agent.code || ')' end;
    v_set := coalesce(v_item -> 'set', '{}'::jsonb);

    for v_field, v_val in select * from jsonb_each(v_set) loop
      if v_field not in ('code', 'name', 'city', 'import_note') then
        raise exception '%: % cannot be changed from the Agents table.', v_who, v_field
          using errcode = '42501';
      end if;
      if jsonb_typeof(v_val) not in ('string', 'null') then
        raise exception 'Invalid save request.' using errcode = '22023';
      end if;
    end loop;

    v_name := case when v_set ? 'name' then btrim(v_set ->> 'name') else v_agent.name end;
    v_code := case when v_set ? 'code' then nullif(btrim(v_set ->> 'code'), '') else v_agent.code end;
    v_city := case when v_set ? 'city' then nullif(btrim(v_set ->> 'city'), '') else v_agent.city end;
    v_note := case when v_set ? 'import_note' then nullif(btrim(v_set ->> 'import_note'), '') else v_agent.import_note end;

    if v_name is null or v_name = '' then
      raise exception '%: name is required.', v_who using errcode = '23502';
    end if;
    if char_length(v_name) > 200 or char_length(coalesce(v_code, '')) > 200 or char_length(coalesce(v_city, '')) > 200 then
      raise exception '%: name, code and city must be 200 characters or fewer.', v_who using errcode = '22001';
    end if;

    v_values := v_agent.custom_values;
    for v_field, v_val in select * from jsonb_each(coalesce(v_item -> 'custom', '{}'::jsonb)) loop
      v_col := coalesce(v_keys ->> v_field, v_field);
      select label into v_label
        from public.agent_custom_columns
       where organisation_id = v_org and id::text = v_col;
      if not found then
        raise exception '%: a column you typed in no longer exists. Reload the page and try again.', v_who
          using errcode = 'P0002';
      end if;
      if jsonb_typeof(v_val) = 'null' then
        v_values := v_values - v_col;
      elsif jsonb_typeof(v_val) = 'string' then
        v_text := btrim(v_val #>> '{}');
        if v_text = '' then
          v_values := v_values - v_col;
        elsif char_length(v_text) > 200 then
          raise exception '%: % must be 200 characters or fewer.', v_who, v_label using errcode = '22001';
        else
          v_values := v_values || jsonb_build_object(v_col, v_text);
        end if;
      else
        raise exception 'Invalid save request.' using errcode = '22023';
      end if;
    end loop;

    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'id', v_agent.id, 'name', v_name, 'code', v_code, 'city', v_city,
      'import_note', v_note, 'custom_values', v_values, 'code_changed', v_code is distinct from v_agent.code
    ));
  end loop;

  if (select count(distinct r ->> 'id') <> count(*) from jsonb_array_elements(v_rows) r) then
    raise exception 'Invalid save request.' using errcode = '22023';
  end if;

  -- Codes are unique per organisation (case-sensitive, as stored). Check the
  -- end state, so swapping two codes works and a clash names the agents.
  select f.code, string_agg(f.name, ', ' order by f.name) as names
    into v_dup
    from (
      select a.id,
             coalesce(r ->> 'name', a.name) as name,
             case when r is null then a.code else r ->> 'code' end as code
        from public.agents a
        left join jsonb_array_elements(v_rows) r on (r ->> 'id')::uuid = a.id
       where a.organisation_id = v_org
    ) f
   where f.code is not null
   group by f.code
  having count(*) > 1
   limit 1;
  if found then
    raise exception 'Code "%" would be used by more than one agent: %.', v_dup.code, v_dup.names
      using errcode = '23505';
  end if;

  -- An agent giving up a code another agent in this save takes: clear it first
  -- (the unique index is checked row by row).
  update public.agents a
     set code = null
   where a.organisation_id = v_org
     and a.code is not null
     and exists (select 1 from jsonb_array_elements(v_rows) r
                  where (r ->> 'code_changed')::boolean and r ->> 'code' = a.code
                    and (r ->> 'id')::uuid <> a.id)
     and exists (select 1 from jsonb_array_elements(v_rows) r
                  where (r ->> 'id')::uuid = a.id and (r ->> 'code_changed')::boolean);

  for v_item in select * from jsonb_array_elements(v_rows) loop
    update public.agents a
       set name = v_item ->> 'name',
           code = v_item ->> 'code',
           city = v_item ->> 'city',
           import_note = v_item ->> 'import_note',
           custom_values = v_item -> 'custom_values',
           updated_at = now()
     where a.id = (v_item ->> 'id')::uuid
       and a.organisation_id = v_org
       and (a.name, a.code, a.city, a.import_note, a.custom_values)
           is distinct from (v_item ->> 'name', v_item ->> 'code', v_item ->> 'city',
                             v_item ->> 'import_note', v_item -> 'custom_values');
    if found then
      v_updated := v_updated + 1;
    end if;
  end loop;

  -- ── Layout (shared by everyone in the organisation) ──
  if jsonb_typeof(p -> 'layout') = 'object' then
    v_order := coalesce(p -> 'layout' -> 'column_order', '[]'::jsonb);
    v_widths := coalesce(p -> 'layout' -> 'column_widths', '{}'::jsonb);
    v_hidden := coalesce(p -> 'layout' -> 'hidden_columns', '[]'::jsonb);
    if jsonb_typeof(v_order) <> 'array' or jsonb_typeof(v_widths) <> 'object'
       or jsonb_typeof(v_hidden) <> 'array' or jsonb_array_length(v_order) > 100 then
      raise exception 'Invalid save request.' using errcode = '22023';
    end if;

    -- Staged column keys become the new ids; unknown or deleted columns are dropped.
    with ids as (
      select case
               when x like 'c:%' and v_keys ? substr(x, 3) then 'c:' || (v_keys ->> substr(x, 3))
               else x
             end as id, ord
        from jsonb_array_elements_text(v_order) with ordinality t(x, ord)
    )
    select coalesce(jsonb_agg(id order by ord), '[]'::jsonb) into v_order
      from ids
     where id = any (v_builtins)
        or exists (select 1 from public.agent_custom_columns c
                    where c.organisation_id = v_org and 'c:' || c.id::text = ids.id);

    with ids as (
      select case
               when x like 'c:%' and v_keys ? substr(x, 3) then 'c:' || (v_keys ->> substr(x, 3))
               else x
             end as id
        from jsonb_array_elements_text(v_hidden) t(x)
    )
    select coalesce(jsonb_agg(distinct id), '[]'::jsonb) into v_hidden
      from ids
     where id <> 'name'
       and (id = any (v_builtins)
            or exists (select 1 from public.agent_custom_columns c
                        where c.organisation_id = v_org and 'c:' || c.id::text = ids.id));

    with w as (
      select case
               when k like 'c:%' and v_keys ? substr(k, 3) then 'c:' || (v_keys ->> substr(k, 3))
               else k
             end as id, v
        from jsonb_each(v_widths) t(k, v)
       where jsonb_typeof(v) = 'number'
    )
    select coalesce(jsonb_object_agg(id, least(800, greatest(60, round((v #>> '{}')::numeric)))), '{}'::jsonb)
      into v_widths
      from w
     where id = any (v_builtins)
        or exists (select 1 from public.agent_custom_columns c
                    where c.organisation_id = v_org and 'c:' || c.id::text = w.id);

    insert into public.agent_table_layouts
      (organisation_id, column_order, column_widths, hidden_columns, updated_by, updated_at)
    values (v_org, v_order, v_widths, v_hidden, v_uid, now())
    on conflict (organisation_id) do update
      set column_order = excluded.column_order,
          column_widths = excluded.column_widths,
          hidden_columns = excluded.hidden_columns,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at;
    v_layout := true;
  elsif p ? 'layout' and jsonb_typeof(p -> 'layout') <> 'null' then
    raise exception 'Invalid save request.' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'columns_added', v_added,
    'columns_renamed', v_renamed,
    'columns_deleted', v_deleted,
    'new_column_ids', v_keys,
    'agents_updated', v_updated,
    'layout_saved', v_layout
  );
end;
$$;

revoke all on function public.save_agents_table(jsonb) from public;
revoke all on function public.save_agents_table(jsonb) from anon;
grant execute on function public.save_agents_table(jsonb) to authenticated;

comment on function public.save_agents_table(jsonb) is
  'Agents table "Save changes": custom columns, shared layout and agent code/name/city/import_note/custom values, all or nothing.';

commit;
