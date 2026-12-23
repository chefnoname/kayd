import { describe, expect, test } from "vitest";
import { NAV_GROUPS, activeHref } from "@/components/layout/nav";

const items = NAV_GROUPS.flatMap((group) => group.items);

describe("sidebar navigation", () => {
  test("every page is listed once", () => {
    const hrefs = items.map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(hrefs).toHaveLength(13);
  });

  test("every group has a link all roles can see, so no heading is left empty", () => {
    for (const group of NAV_GROUPS) {
      expect(group.items.some((item) => !item.roles)).toBe(true);
    }
  });

  test("only the closest link is highlighted", () => {
    expect(activeHref("/dashboard", items)).toBe("/dashboard");
    expect(activeHref("/dashboard/profile", items)).toBe("/dashboard/profile");
    expect(activeHref("/admin/team", items)).toBe("/admin/team");
    expect(activeHref("/agents/123", items)).toBe("/agents");
    expect(activeHref("/agent-deposits", items)).toBe("/agent-deposits");
    expect(activeHref("/elsewhere", items)).toBeNull();
  });
});
