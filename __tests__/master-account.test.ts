/**
 * Runs every migration against a real (in-memory) Postgres, then checks what
 * the Kayd master account can and cannot do through row-level security.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCESS_ACTION_LABEL } from "@/lib/console/activity";

const MASTER = "00000000-0000-0000-0000-0000000000a1";
const COLLEAGUE = "00000000-0000-0000-0000-0000000000a2";
const CLIENT_A = "00000000-0000-0000-0000-0000000000c1";
const CLIENT_B = "00000000-0000-0000-0000-0000000000c2";
const DIR = join(process.cwd(), "supabase/migrations");

let db: PGlite;
let orgA: string;
let orgB: string;

const val = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
  Object.values((await db.query<Record<string, T>>(sql, params)).rows[0] ?? {})[0];

/** Run one statement the way the browser does: as this login, under RLS. */
async function as<T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}';`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role; reset request.jwt.claim.sub;");
  }
}

const open = (staff: string, org: string | null, ends = "8 hours") =>
  db.query(
    `insert into kayd_access_log (organisation_id, staff_id, staff_name, action, expires_at)
     values ($1, $2, 'Kayd', 'opened_account', now() + $3::interval)`,
    [org, staff, ends]
  );
const close = (staff: string, org: string) =>
  db.query(
    `insert into kayd_access_log (organisation_id, staff_id, staff_name, action) values ($1, $2, 'Kayd', 'closed_account')`,
    [org, staff]
  );
const orgOf = async (user: string) => (await as<{ o: string | null }>(user, "select current_org_id() o"))[0].o;
const lastLog = async () =>
  (await db.query("select action, target_name, organisation_id from kayd_access_log order by id desc limit 1")).rows[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    grant usage on schema public, auth to anon, authenticated, service_role;
    create table auth.users (
      id uuid primary key, email text, last_sign_in_at timestamptz, email_confirmed_at timestamptz,
      raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}', created_at timestamptz default now()
    );
    create table auth.sessions (id serial, user_id uuid, updated_at timestamptz);
    create table auth.refresh_tokens (id serial, user_id text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  `);
  for (const file of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()) {
    // 004 to 008 already use the names that 009 gives, so rename up front.
    if (file.startsWith("009_")) continue;
    if (file.startsWith("002_")) {
      await db.exec(`alter table settlements rename to agent_deposits;
                     alter table agents rename column last_settlement to last_agent_deposit;
                     alter table staff_users add column organisation_id uuid; -- 005 reads it before adding it
      `);
    }
    await db.exec(readFileSync(join(DIR, file), "utf8").replace(/create extension[^;]*;/gi, "")).catch((e) => {
      throw new Error(`${file}: ${e.message}`);
    });
  }
  // Safe to run twice.
  await db.exec(readFileSync(join(DIR, "030_master_account.sql"), "utf8"));
  await db.exec(readFileSync(join(DIR, "032_several_masters.sql"), "utf8"));

  await db.query("insert into auth.users (id, email) values ($1, 'a@client.test'), ($2, 'b@client.test')", [CLIENT_A, CLIENT_B]);
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data)
     values ($1, 'master@kayd.test', '{"kayd_staff": true}'), ($2, 'colleague@kayd.test', '{"kayd_staff": true}')`,
    [MASTER, COLLEAGUE]
  );
  await db.query(
    "insert into kayd_staff (id, email, name) values ($1, 'master@kayd.test', 'Kayd'), ($2, 'colleague@kayd.test', 'Colleague')",
    [MASTER, COLLEAGUE]
  );
  orgA = await val("select organisation_id from staff_users where id = $1", [CLIENT_A]);
  orgB = await val("select organisation_id from staff_users where id = $1", [CLIENT_B]);
  await db.query("insert into agents (name, city, organisation_id) values ('Agent A', 'London', $1), ('Agent B', 'Leeds', $2)", [orgA, orgB]);
}, 60_000);

afterAll(() => db.close());

beforeEach(async () => {
  await db.exec("update kayd_staff set is_master = (email = 'master@kayd.test'); update organisations set status = 'active';");
  await close(MASTER, orgA);
  await close(COLLEAGUE, orgA);
});

describe("who is a master", () => {
  it("allows several, each with their own open account", async () => {
    await db.exec("select kayd_add_master(' Colleague@Kayd.test ')");
    expect(await lastLog()).toMatchObject({ action: "master_changed", target_name: "Colleague" });
    expect(await val("select count(*)::int from kayd_staff where is_master")).toBe(2);
    await open(MASTER, orgA);
    await open(COLLEAGUE, orgB);
    expect(await orgOf(MASTER)).toBe(orgA);
    expect(await orgOf(COLLEAGUE)).toBe(orgB);
    await close(MASTER, orgA);
    expect(await orgOf(COLLEAGUE)).toBe(orgB);
  });

  it("logs a change under the master who made it", async () => {
    await db.exec("select kayd_add_master('colleague@kayd.test')");
    await open(COLLEAGUE, orgA);
    await as(COLLEAGUE, "update agents set city = 'Luton' where name = 'Agent A'");
    expect(await val("select staff_id from kayd_access_log order by id desc limit 1")).toBe(COLLEAGUE);
  });

  it("removes one at once, but never the last", async () => {
    await db.exec("select kayd_add_master('colleague@kayd.test')");
    await open(COLLEAGUE, orgA);
    await db.exec("select kayd_remove_master('colleague@kayd.test')");
    expect(await orgOf(COLLEAGUE)).toBeNull();
    expect(await lastLog()).toMatchObject({ action: "master_removed", target_name: "Colleague" });
    await expect(db.exec("select kayd_remove_master('colleague@kayd.test')")).rejects.toThrow(/not a master/);
    await expect(db.exec("select kayd_remove_master('master@kayd.test')")).rejects.toThrow(/only master account/);
  });

  it("refuses an email that is not Kayd staff, and removing the master", async () => {
    await expect(db.exec("select kayd_add_master('a@client.test')")).rejects.toThrow(/No active Kayd staff/);
    await expect(db.query("update kayd_staff set removed_at = now() where id = $1", [MASTER])).rejects.toThrow(
      /kayd_staff_master_not_removed/
    );
  });

  it("clears the empty organisation that signup can give a new Kayd login", async () => {
    // Supabase inserts the user first and sets app_metadata afterwards.
    const id = "00000000-0000-0000-0000-0000000000a3";
    await db.query("insert into auth.users (id, email) values ($1, 'new@kayd.test')", [id]);
    await db.query(`update auth.users set raw_app_meta_data = '{"kayd_staff": true}' where id = $1`, [id]);
    await db.query("insert into kayd_staff (id, email, name) values ($1, 'new@kayd.test', 'New')", [id]);
    const stray = await val("select organisation_id from staff_users where id = $1", [id]);
    expect(stray).toBeTruthy();

    await db.query("insert into agents (name, city, organisation_id) values ('Real', 'London', $1)", [stray]);
    await expect(db.exec("select kayd_add_master('new@kayd.test')")).rejects.toThrow(/also a client login/);
    await db.query("delete from agents where organisation_id = $1", [stray]);

    await db.exec("select kayd_add_master('new@kayd.test')");
    expect(await val("select count(*)::int from organisations where id = $1", [stray])).toBe(0);
    await open(id, orgA);
    expect(await orgOf(id)).toBe(orgA);
  });

  it("can't be chosen by a signed-in person", async () => {
    await expect(as(CLIENT_A, "select kayd_add_master('a@client.test')")).rejects.toThrow(/permission denied/);
    await expect(as(MASTER, "select kayd_remove_master('master@kayd.test')")).rejects.toThrow(/permission denied/);
    await as(CLIENT_A, "update kayd_staff set is_master = false");
    expect(await val("select id from kayd_staff where is_master")).toBe(MASTER);
  });
});

describe("opening an account", () => {
  it("shows nothing until one is open", async () => {
    expect(await orgOf(MASTER)).toBeNull();
    expect(await as(MASTER, "select * from agents")).toEqual([]);
    expect(await as(MASTER, "select * from organisations")).toEqual([]);
  });

  it("gives the admin's view of that organisation, and only that one", async () => {
    await open(MASTER, orgA);
    expect((await as(MASTER, "select name from agents")).map((r) => r.name)).toEqual(["Agent A"]);
    expect((await as(MASTER, "select id from organisations")).map((r) => r.id)).toEqual([orgA]);
    expect((await as(MASTER, "select id from staff_users")).map((r) => r.id)).toEqual([CLIENT_A]);
    expect(await as(MASTER, "select current_user_role() r")).toEqual([{ r: "admin" }]);

    await open(MASTER, orgB);
    expect((await as(MASTER, "select name from agents")).map((r) => r.name)).toEqual(["Agent B"]);
  });

  it("ends on close and when the time runs out", async () => {
    await open(MASTER, orgA);
    await close(MASTER, orgA);
    expect(await orgOf(MASTER)).toBeNull();
    await open(MASTER, orgA, "-1 second");
    expect(await orgOf(MASTER)).toBeNull();
  });

  it("needs an organisation and an end within 8 hours, but no reason", async () => {
    await expect(open(MASTER, null)).rejects.toThrow(/open_account_check/);
    await expect(open(MASTER, orgA, "9 hours")).rejects.toThrow(/open_account_check/);
  });

  it("does nothing for other Kayd staff or for clients", async () => {
    await open(COLLEAGUE, orgA);
    expect(await orgOf(COLLEAGUE)).toBeNull();
    await open(CLIENT_A, orgB);
    expect(await orgOf(CLIENT_A)).toBe(orgA);
  });

  it("can't be granted from the browser", async () => {
    await expect(
      as(MASTER, `insert into kayd_access_log (organisation_id, staff_id, staff_name, action, expires_at)
                  values ('${orgA}', '${MASTER}', 'x', 'opened_account', now() + interval '1 hour')`)
    ).rejects.toThrow(/row-level security/);
  });

  it("still works for a suspended organisation, whose own people stay shut out", async () => {
    await db.query("update organisations set status = 'suspended' where id = $1", [orgA]);
    await open(MASTER, orgA);
    expect(await orgOf(MASTER)).toBe(orgA);
    expect(await orgOf(CLIENT_A)).toBeNull();
  });
});

describe("changes by the master", () => {
  it("are saved and logged, where no signed-in person can read them", async () => {
    await open(MASTER, orgA);
    await as(MASTER, "insert into agents (name, city, organisation_id) values ('New', 'Bristol', $1)", [orgA]);
    expect(await lastLog()).toEqual({ action: "added_record", target_name: "agent", organisation_id: orgA });
    await as(MASTER, "update agents set city = 'Bath' where name = 'New'");
    expect(await lastLog()).toMatchObject({ action: "edited_record", target_name: "agent" });
    await as(MASTER, "delete from agents where name = 'New'");
    expect(await lastLog()).toMatchObject({ action: "deleted_record", target_name: "agent" });

    const seen = (user: string) => as(user, "select 1 from kayd_access_log where action = 'deleted_record'");
    expect(await seen(CLIENT_A)).toHaveLength(0);
    expect(await seen(CLIENT_B)).toHaveLength(0);
    expect(await val("select actor_id from activity_log where action = 'delete' order by id desc limit 1")).toBe(MASTER);
  });

  it("can't reach another organisation", async () => {
    await open(MASTER, orgA);
    await expect(
      as(MASTER, "insert into agents (name, city, organisation_id) values ('X', 'Y', $1)", [orgB])
    ).rejects.toThrow(/row-level security/);
    await as(MASTER, "update agents set city = 'Changed' where organisation_id = $1", [orgB]);
    expect(await val("select city from agents where name = 'Agent B'")).toBe("Leeds");
  });

  it("save where a column points at the client's own staff", async () => {
    await open(MASTER, orgA);
    const agent = await val("select id from agents where name = 'Agent A'");
    const rows = await as(
      MASTER,
      `insert into agent_deposits (organisation_id, agent_id, date, amount_received_gbp, amount_usd_equivalent, rate_used, new_agent_balance_usd, receipt_number, recorded_by)
       values ($1, $2, current_date, 100, 127, 1.27, 0, 'M-1', $3) returning recorded_by`,
      [orgA, agent, MASTER]
    );
    expect(rows).toEqual([{ recorded_by: null }]);
    expect((await db.query("select 1 from kayd_access_log where action = 'added_record' and target_name = 'agent deposit'")).rows).toHaveLength(1);
    // Server routes have no auth.uid(); the value alone must be enough.
    await db.query("insert into daily_rates (organisation_id, date, gbp_to_usd, set_by) values ($1, '2026-01-01', 1.3, $2)", [orgA, MASTER]);
    expect(await val("select set_by from daily_rates where date = '2026-01-01'")).toBeNull();
  });

  it("leave a client's own changes alone", async () => {
    const before = await val("select count(*)::int from kayd_access_log");
    const [row] = await as(
      CLIENT_A,
      "insert into daily_rates (organisation_id, date, gbp_to_usd, set_by) values ($1, '2026-01-02', 1.3, $2) returning set_by",
      [orgA, CLIENT_A]
    );
    expect(row.set_by).toBe(CLIENT_A);
    expect(await val("select count(*)::int from kayd_access_log")).toBe(before);
  });
});

it("covers every client table, and labels every action it writes", async () => {
  // agent_pl_*: worked out by the database. agent_table_layouts: how a table is displayed.
  // staff_invites (031): only the server writes it, and the invite route logs it.
  const skip = ["kayd_staff", "kayd_access_log", "activity_log", "agent_pl_realised", "agent_pl_snapshots", "agent_table_layouts", "staff_invites"];
  const { rows } = await db.query<{ relname: string }>(`
    select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'log_kayd_change')`);
  expect(rows.map((r) => r.relname).filter((t) => !skip.includes(t))).toEqual([]);
  const { rows: actions } = await db.query<{ action: string }>("select distinct action from kayd_access_log");
  expect(actions.map((a) => a.action).filter((a) => !ACCESS_ACTION_LABEL[a])).toEqual([]);
});

describe("the console login", () => {
  const login = async (id: string, staff: object[]) => {
    vi.doMock("@/lib/supabase-admin", () => ({
      createAdminClient: () => ({
        from: () => ({ select: () => ({ is: async () => ({ data: staff }) }) }),
      }),
    }));
    vi.resetModules();
    return (await import("@/lib/console/server")).staffFromUserId(id);
  };
  const row = (id: string, extra: object = {}) => ({ id, name: "K", email: "k@kayd.test", ...extra });

  it("is the master account and nobody else", async () => {
    const staff = [row(MASTER, { is_master: true }), row(COLLEAGUE, { is_master: false })];
    expect(await login(MASTER, staff)).toMatchObject({ id: MASTER, isMaster: true });
    expect(await login(COLLEAGUE, staff)).toBeNull();
    expect(await login(CLIENT_A, staff)).toBeNull();
  });

  it("works as before until a master is chosen", async () => {
    expect(await login(COLLEAGUE, [row(COLLEAGUE)])).toMatchObject({ isMaster: false });
  });
});
