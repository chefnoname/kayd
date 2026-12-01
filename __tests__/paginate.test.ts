import { describe, test, expect } from "vitest";
import { paginate, AGENTS_PAGE_SIZE } from "@/lib/paginate";

const list = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("paginate", () => {
  test("page size constant is 15", () => {
    expect(AGENTS_PAGE_SIZE).toBe(15);
  });

  test("first page of a long list", () => {
    const r = paginate(list(52), 1, 15);
    expect(r.pageItems).toEqual(list(15));
    expect(r).toMatchObject({ pageCount: 4, from: 1, to: 15, total: 52, page: 1 });
  });

  test("middle page", () => {
    const r = paginate(list(52), 2, 15);
    expect(r.pageItems[0]).toBe(16);
    expect(r).toMatchObject({ from: 16, to: 30, page: 2 });
  });

  test("last partial page", () => {
    const r = paginate(list(52), 4, 15);
    expect(r.pageItems).toEqual([46, 47, 48, 49, 50, 51, 52]);
    expect(r).toMatchObject({ from: 46, to: 52, pageCount: 4 });
  });

  test("exact multiple of the page size has no empty trailing page", () => {
    const r = paginate(list(30), 2, 15);
    expect(r.pageCount).toBe(2);
    expect(r).toMatchObject({ from: 16, to: 30, total: 30 });
    expect(paginate(list(30), 3, 15).page).toBe(2);
  });

  test("empty list", () => {
    const r = paginate([], 5, 15);
    expect(r).toEqual({ pageItems: [], pageCount: 1, from: 0, to: 0, total: 0, page: 1 });
  });

  test("clamps pages below 1 and above the last", () => {
    expect(paginate(list(20), 0, 15).page).toBe(1);
    expect(paginate(list(20), -3, 15).page).toBe(1);
    expect(paginate(list(20), 99, 15)).toMatchObject({ page: 2, from: 16, to: 20 });
    expect(paginate(list(20), NaN, 15).page).toBe(1);
  });

  test("15 or fewer items fit on one page", () => {
    expect(paginate(list(15), 1, 15).pageCount).toBe(1);
    expect(paginate(list(16), 1, 15).pageCount).toBe(2);
  });
});
