/** Runs migration 029 on an in-memory Postgres: the sums, who sees what, and the log. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeEvent } from "@/lib/console/activity";

const ORG_A = "00000000-0000-0000-0000-00000000000a";
const ORG_B = "00000000-0000-0000-0000-00000000000b";

let db: PGlite;

const as = (role: string, org = "") =>
  db.exec(`reset role; select set_config('test.org', '${org}', false); set role ${role};`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    grant usage on schema auth to authenticated;
    create table public.organisations (id uuid primary key);
    insert into public.organisations values ('${ORG_A}'), ('${ORG_B}');
    create function public.current_org_id() returns uuid language sql as
      $$ select nullif(current_setting('test.org', true), '')::uuid $$;
    create table public.logged (op text, new_data jsonb);
    create function public.log_activity() returns trigger language plpgsql security definer as
      $$ begin insert into public.logged values (TG_OP, to_jsonb(NEW)); return coalesce(NEW, OLD); end $$;
  `);
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/029_sales.sql"), "utf8");
  await db.exec(sql);
  await db.exec(sql); // safe to run twice
}, 30_000);

afterAll(() => db.close());

const insert = (org: string, gbp: number, rate: number) =>
  db.query<{ amount_usd: string }>(
    `insert into public.sales (organisation_id, sent_to, amount_gbp, rate, date)
     values ($1, 'Mogadishu', $2, $3, '2026-12-22') returning amount_usd`,
    [org, gbp, rate]
  );

describe("sales", () => {
  it("works out the dollars and logs the sale", async () => {
    await as("authenticated", ORG_A);
    const { rows } = await insert(ORG_A, 1400, 1.2825);
    expect(Number(rows[0].amount_usd)).toBe(1795.5);
    await db.exec("reset role");
    const log = await db.query<{ op: string }>("select op from public.logged");
    expect(log.rows).toEqual([{ op: "INSERT" }]);
  });

  it("keeps each organisation to its own sales", async () => {
    await as("authenticated", ORG_B);
    expect((await db.query("select * from public.sales")).rows).toHaveLength(0);
    await expect(insert(ORG_A, 10, 1.2)).rejects.toThrow(/row-level security/);
  });

  it("refuses signed-out visitors and amounts or rates of zero", async () => {
    await as("anon");
    await expect(db.query("select * from public.sales")).rejects.toThrow(/permission denied/);
    await as("authenticated", ORG_A);
    await expect(insert(ORG_A, 0, 1.2)).rejects.toThrow(/check constraint/);
    await expect(insert(ORG_A, 10, 0)).rejects.toThrow(/check constraint/);
  });

  it("reads clearly in the activity log", () => {
    const event = describeEvent(
      {
        entity_type: "sales",
        action: "insert",
        old_data: null,
        new_data: { sent_to: "Mogadishu", amount_gbp: 100 },
      } as any,
      true
    );
    expect([event.label, event.detail, event.amount]).toEqual([
      "Sale",
      "Sales transaction recorded to Mogadishu",
      "£100.00",
    ]);
  });
});
