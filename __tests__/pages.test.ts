import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SWITCHABLE_PAGES, cleanHiddenPages, hiddenPageFor, isHiddenHref } from "../lib/pages";
import { NAV_GROUPS } from "../components/layout/nav";

describe("switchable pages", () => {
  it("only names pages that are in the side menu", () => {
    const hrefs = NAV_GROUPS.flatMap((g) => g.items).map((i) => i.href);
    for (const p of SWITCHABLE_PAGES) expect(hrefs).toContain(p.href);
  });

  it("never lets a core page be switched off", () => {
    const core = ["/dashboard", "/agents", "/agent-deposits", "/locations", "/end-of-day", "/admin/team"];
    for (const href of core) expect(SWITCHABLE_PAGES.some((p) => p.href === href)).toBe(false);
  });

  it("drops anything that is not a known page key", () => {
    expect(cleanHiddenPages(["payouts", "dashboard", 7, "payouts", null, "sales"])).toEqual(["payouts", "sales"]);
    expect(cleanHiddenPages(null)).toEqual([]);
    expect(cleanHiddenPages("payouts")).toEqual([]);
  });

  it("matches a switched-off page and everything under it, and nothing else", () => {
    expect(hiddenPageFor("/payouts", ["payouts"])?.label).toBe("Payouts");
    expect(hiddenPageFor("/payouts/123", ["payouts"])?.key).toBe("payouts");
    expect(hiddenPageFor("/cash-in-transit", ["collections"])?.label).toBe("HQ Collections");
    expect(hiddenPageFor("/payouts-archive", ["payouts"])).toBeNull();
    expect(hiddenPageFor("/sales", ["payouts"])).toBeNull();
    expect(hiddenPageFor("/payouts", [])).toBeNull();
  });

  it("hides the matching menu link only", () => {
    expect(isHiddenHref("/expenses", ["expenses"])).toBe(true);
    expect(isHiddenHref("/end-of-day", ["expenses"])).toBe(false);
  });

  it("ships a migration that leaves every page on by default", () => {
    const sql = readFileSync(join(__dirname, "../supabase/migrations/033_hidden_pages.sql"), "utf8");
    expect(sql).toMatch(/add column if not exists hidden_pages text\[\] not null default '\{\}'/);
  });
});
