/**
 * Runs the migrations against a real (in-memory) Postgres, adds the old policies
 * the live database still had, and checks who can reach what before and after 031.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ADMIN_A = "00000000-0000-0000-0000-0000000000a1";
const STAFF_A = "00000000-0000-0000-0000-0000000000a2";
const ADMIN_B = "00000000-0000-0000-0000-0000000000b1";
const NEW = "00000000-0000-0000-0000-0000000000c1";
const DIR = join(process.cwd(), "supabase/migrations");
const TIGHTEN = "031_tighten_access.sql";
const ORG_TABLES = [
  "agent_deposits", "agents", "collection_pickups", "daily_balances",
  "daily_rates", "individual_deposits", "regional_offices", "staff_users",
];

let db: PGlite;
let orgA: string;
let orgB: string;

const run = (file: string) =>
  db.exec(readFileSync(join(DIR, file), "utf8").replace(/create extension[^;]*;/gi, ""));
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0];

/** Run one statement the way the browser does: as this login, under RLS. */
async function as(user: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`set role ${user ? "authenticated" : "anon"}; set request.jwt.claim.sub = '${user ?? ""}';`);
  try {
    const r = await db.query<Record<string, unknown>>(sql, params);
    return r.fields.length ? r.rows : r.affectedRows;
  } finally {
    await db.exec("reset role; reset request.jwt.claim.sub;");
  }
}

const signUp = (id: string, email: string, meta: object) =>
  db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [id, email, meta]);
const person = (id: string) =>
  one("select role, organisation_id, invited_by, name from staff_users where id = $1", [id]);
const invite = async (email: string, org = orgA) =>
  (await one<{ id: string }>(
    "insert into staff_invites (organisation_id, email, invited_by) values ($1, $2, $3) returning id",
    [org, email, ADMIN_A]
  )).id;

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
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
    if (file.startsWith("009_") || file === TIGHTEN) continue;
    if (file.startsWith("002_")) {
      await db.exec(`alter table settlements rename to agent_deposits;
                     alter table agents rename column last_settlement to last_agent_deposit;
                     alter table staff_users add column organisation_id uuid;`);
    }
    await run(file);
  }

  // Found on the live database, not in any migration.
  await db.exec(`
    create function get_my_org_id() returns uuid language sql security definer set search_path = public as
      $$ select organisation_id from staff_users where id = auth.uid() limit 1 $$;
    create policy org_insert on staff_users for insert with check (true);
    ${ORG_TABLES.map((t) => `create policy org_isolation on ${t} for all using (organisation_id = get_my_org_id());`).join("\n")}
  `);

  await signUp(ADMIN_A, "a@client.test", { name: "A", role: "admin" });
  await signUp(ADMIN_B, "b@client.test", { name: "B", role: "admin" });
  orgA = (await person(ADMIN_A)).organisation_id as string;
  orgB = (await person(ADMIN_B)).organisation_id as string;
  await signUp(STAFF_A, "staff@client.test", { organisation_id: orgA, invited_by: ADMIN_A });
  await db.query("insert into agents (name, city, organisation_id) values ('Agent A', 'London', $1), ('Agent B', 'Leeds', $2)", [orgA, orgB]);
  await db.exec(`insert into agent_deposits (agent_id, organisation_id, date, amount_received_gbp, rate_used, amount_usd_equivalent, new_agent_balance_usd)
                 select id, organisation_id, current_date, 100, 1.3, 130, 0 from agents`);
}, 60_000);

afterEach(() => db.close());

describe("before 031, as the live database was", () => {
  it("had the gaps", async () => {
    expect(await as(ADMIN_A, "select id from agent_deposits")).toHaveLength(2);
    expect(await as(STAFF_A, "update staff_users set role = 'admin' where id = $1", [STAFF_A])).toBe(1);
    await signUp(NEW, "x@else.test", { organisation_id: orgB, role: "admin" });
    expect(await person(NEW)).toMatchObject({ role: "admin", organisation_id: orgB });
    await db.query("update staff_users set locked_at = now() where id = $1", [ADMIN_A]);
    expect(await as(ADMIN_A, "select id from agents")).toHaveLength(1);
  });
});

describe("after 031", () => {
  beforeEach(async () => {
    await run(TIGHTEN);
    await run(TIGHTEN); // safe to run twice
  });

  it("leaves no policy open to everyone", async () => {
    const { rows } = await db.query(
      "select tablename, policyname from pg_policies where schemaname = 'public' and (qual = 'true' or with_check = 'true' or policyname = 'org_isolation')"
    );
    expect(rows).toEqual([]);
  });

  it("keeps deposits inside their organisation, and still usable there", async () => {
    expect(await as(ADMIN_A, "select organisation_id from agent_deposits")).toEqual([{ organisation_id: orgA }]);
    expect(await as(ADMIN_A, "update agent_deposits set date = date where organisation_id = $1", [orgB])).toBe(0);
    expect(await as(ADMIN_A, "delete from agent_deposits where organisation_id = $1", [orgB])).toBe(0);
    expect(await as(null, "select id from agent_deposits")).toEqual([]);
    expect(
      await as(
        STAFF_A,
        `insert into agent_deposits (agent_id, organisation_id, date, amount_received_gbp, rate_used, amount_usd_equivalent, new_agent_balance_usd)
         select id, organisation_id, current_date, 50, 1.3, 65, 0 from agents`
      )
    ).toBe(1);
  });

  it.each(ORG_TABLES.filter((t) => t !== "staff_users"))("keeps read and write policies on %s", async (table) => {
    const { rows } = await db.query<{ cmd: string }>(
      "select cmd from pg_policies where tablename = $1 order by cmd", [table]
    );
    expect(rows.map((r) => r.cmd)).toEqual(["ALL", "SELECT"]);
  });

  it("hides everything from a locked person or a suspended organisation", async () => {
    await db.query("update staff_users set locked_at = now() where id = $1", [ADMIN_A]);
    await db.query("update organisations set status = 'suspended' where id = $1", [orgB]);
    for (const user of [ADMIN_A, ADMIN_B]) {
      expect(await as(user, "select id from agents")).toEqual([]);
      expect(await as(user, "select id from staff_users")).toEqual([]);
    }
  });

  it("lets people see their team and change their own details", async () => {
    expect(await as(STAFF_A, "select id from staff_users")).toHaveLength(2);
    expect(await as(STAFF_A, "update staff_users set name = 'New', email = 'n@client.test' where id = $1", [STAFF_A])).toBe(1);
    expect(await as(STAFF_A, "update staff_users set last_active_at = now() where id = $1", [STAFF_A])).toBe(1);
  });

  it("does not let anyone change roles, locks or other people from the browser", async () => {
    for (const set of ["role = 'admin'", "locked_at = null", "status = 'active'", `organisation_id = '${orgB}'`]) {
      await expect(as(STAFF_A, `update staff_users set ${set} where id = $1`, [STAFF_A])).rejects.toThrow(/permission denied/);
    }
    expect(await as(ADMIN_A, "update staff_users set name = 'x' where id = $1", [STAFF_A])).toBe(0);
    await expect(as(ADMIN_A, "delete from staff_users where id = $1", [STAFF_A])).rejects.toThrow(/permission denied/);
    await expect(
      as(ADMIN_A, "insert into staff_users (id, email, organisation_id) values ($1, 'x@x.test', $2)", [NEW, orgB])
    ).rejects.toThrow(/permission denied/);
  });

  it("still lets the server change a role", async () => {
    await db.exec("set role service_role");
    const r = await db.query("update staff_users set role = 'admin' where id = $1", [STAFF_A]);
    await db.exec("reset role");
    expect(r.affectedRows).toBe(1);
  });

  it("gives a public signup its own organisation", async () => {
    await signUp(NEW, "new@client.test", { name: "New", role: "admin" });
    const p = await person(NEW);
    expect(p).toMatchObject({ role: "admin", name: "New", invited_by: null });
    expect([orgA, orgB]).not.toContain(p.organisation_id);
  });

  it("puts an invited person in the inviter's organisation as staff, once", async () => {
    const id = await invite("new@client.test");
    await signUp(NEW, "New@Client.test", { invite_id: id, role: "admin" });
    expect(await person(NEW)).toMatchObject({ role: "staff", organisation_id: orgA, invited_by: ADMIN_A });
    await expect(signUp("00000000-0000-0000-0000-0000000000c2", "new@client.test", { invite_id: id })).rejects.toThrow(/not valid/);
  });

  it("refuses a signup that picks its own organisation or borrows an invite", async () => {
    const id = await invite("new@client.test");
    await expect(signUp(NEW, "x@else.test", { organisation_id: orgB, role: "admin" })).rejects.toThrow(/needs an invite/);
    await expect(signUp(NEW, "x@else.test", { invited_by: ADMIN_B })).rejects.toThrow(/needs an invite/);
    await expect(signUp(NEW, "x@else.test", { invite_id: id })).rejects.toThrow(/not valid/);
    await expect(signUp(NEW, "x@else.test", { invite_id: "nonsense" })).rejects.toThrow(/not valid/);
    expect(await person(NEW)).toBeUndefined();
  });

  it("keeps invites out of the browser's reach", async () => {
    for (const user of [ADMIN_A, null]) {
      await expect(as(user, "select * from staff_invites")).rejects.toThrow(/permission denied/);
      await expect(
        as(user, "insert into staff_invites (organisation_id, email) values ($1, 'x@x.test')", [orgB])
      ).rejects.toThrow(/permission denied/);
    }
  });
});
