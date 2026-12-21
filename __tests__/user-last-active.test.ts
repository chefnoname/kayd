/**
 * Runs migration 028 against a real (in-memory) Postgres with just enough of
 * the auth schema to check the three sources and who may call the functions.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { latest } from "@/lib/last-active";

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const SIGN_IN = "2026-12-15T15:47:19.000Z";
const REFRESH = "2026-12-20T18:21:42.000Z";
const ACTIVITY = "2026-12-20T18:25:49.000Z";

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, last_sign_in_at timestamptz);
    create table auth.sessions (id serial, user_id uuid, updated_at timestamptz);
    create table public.activity_log (id serial, actor_id uuid, created_at timestamptz);
    -- Supabase grants new public functions to these roles by default.
    alter default privileges in schema public
      grant execute on functions to anon, authenticated, service_role;
  `);
  await db.exec(
    readFileSync(join(process.cwd(), "supabase/migrations/028_user_last_active.sql"), "utf8")
  );
}, 30_000);

afterAll(() => db.close());

beforeEach(async () => {
  await db.exec("reset role; truncate auth.users, auth.sessions, public.activity_log;");
});

const addUser = (id: string, signIn: string | null) =>
  db.query("insert into auth.users values ($1, $2)", [id, signIn]);
const addSession = (id: string, at: string) =>
  db.query("insert into auth.sessions (user_id, updated_at) values ($1, $2)", [id, at]);
const addActivity = (id: string, at: string) =>
  db.query("insert into public.activity_log (actor_id, created_at) values ($1, $2)", [id, at]);

async function lastActive(id: string): Promise<string | null> {
  const { rows } = await db.query<{ t: Date | null }>("select public.user_last_active($1) as t", [id]);
  return rows[0].t?.toISOString() ?? null;
}

describe("user_last_active", () => {
  it("uses the activity log when it is the latest", async () => {
    await addUser(A, SIGN_IN);
    await addSession(A, REFRESH);
    await addActivity(A, SIGN_IN);
    await addActivity(A, ACTIVITY);
    expect(await lastActive(A)).toBe(ACTIVITY);
  });

  it("uses the latest session refresh when there is no recent activity", async () => {
    await addUser(A, SIGN_IN);
    await addSession(A, SIGN_IN);
    await addSession(A, REFRESH);
    expect(await lastActive(A)).toBe(REFRESH);
  });

  it("uses the sign-in when it is the latest", async () => {
    await addUser(A, ACTIVITY);
    await addSession(A, REFRESH);
    await addActivity(A, SIGN_IN);
    expect(await lastActive(A)).toBe(ACTIVITY);
  });

  it("keeps the last activity after every session is deleted", async () => {
    await addUser(A, SIGN_IN);
    await addSession(A, REFRESH);
    await addActivity(A, ACTIVITY);
    await db.query("delete from auth.sessions where user_id = $1", [A]);
    expect(await lastActive(A)).toBe(ACTIVITY);
  });

  it("is null for someone who has never signed in, and ignores other people", async () => {
    await addUser(A, null);
    await addUser(B, SIGN_IN);
    await addSession(B, REFRESH);
    await addActivity(B, ACTIVITY);
    expect(await lastActive(A)).toBeNull();
  });
});

describe("users_last_active", () => {
  it("returns only the people asked for, with the real sign-in time", async () => {
    await addUser(A, SIGN_IN);
    await addActivity(A, ACTIVITY);
    await addUser(B, REFRESH);
    const { rows } = await db.query<{ user_id: string; last_active_at: Date; last_sign_in_at: Date }>(
      "select * from public.users_last_active($1::uuid[])",
      [[A]]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].user_id).toBe(A);
    expect(rows[0].last_active_at.toISOString()).toBe(ACTIVITY);
    expect(rows[0].last_sign_in_at.toISOString()).toBe(SIGN_IN);
  });
});

describe("permissions", () => {
  const calls = [
    `select public.user_last_active('${A}')`,
    `select * from public.users_last_active(array['${A}']::uuid[])`,
  ];

  it.each(["anon", "authenticated"])("%s is refused", async (role) => {
    await db.exec(`set role ${role}`);
    for (const sql of calls) await expect(db.query(sql)).rejects.toThrow(/permission denied/);
  });

  it("service_role is allowed", async () => {
    await db.exec("set role service_role");
    for (const sql of calls) await expect(db.query(sql)).resolves.toBeDefined();
  });
});

describe("latest", () => {
  it("compares times, not text, and ignores empty values", () => {
    expect(latest([null, "2026-12-20T18:25:49+00:00", "2026-12-20T19:00:00+04:00"])).toBe(
      "2026-12-20T18:25:49+00:00"
    );
    expect(latest([null])).toBeNull();
    expect(latest([])).toBeNull();
  });
});
