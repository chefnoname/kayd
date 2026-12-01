import { describe, test, expect } from "vitest";
import {
  buildSavePayload,
  canAddColumn,
  changeCount,
  columnLabelError,
  effectiveColumns,
  effectiveLayout,
  effectiveValues,
  initialTableState,
  mergeCustomValues,
  normaliseCell,
  normaliseLayout,
  pageSummary,
  rowMatchesQuery,
  saveErrorMessage,
  tableReducer,
  validateTable,
  BUILTIN_COLUMN_IDS,
  MAX_CUSTOM_COLUMNS,
  type Baseline,
  type TableAction,
  type TableState,
} from "@/components/agents/agentTableModel";

const COL = "11111111-0000-0000-0000-000000000001";

const baseline = (): Baseline => ({
  agents: [
    { id: "a1", name: "LONDON", code: "UKLON1", city: null, import_note: "Name is only a city.", custom_values: {} },
    { id: "a2", name: "Fatima Abas", code: null, city: "Leeds", import_note: null, custom_values: { [COL]: "Desk 4" } },
    { id: "a3", name: "UKHABO", code: "UKHABO", city: null, import_note: "Name is a code.", custom_values: {} },
  ],
  columns: [{ id: COL, label: "Desk" }],
  layout: null,
});

const run = (...actions: TableAction[]): TableState =>
  actions.reduce(tableReducer, initialTableState(baseline()));

describe("cell edits", () => {
  test("an edit is staged and counted; values are trimmed, casing kept", () => {
    const s = run({ type: "edit", agentId: "a1", field: "name", value: "  london Main " });
    expect(s.staged.cells).toEqual({ a1: { name: "london Main" } });
    expect(changeCount(s.staged)).toBe(1);
    expect(effectiveValues(s, s.baseline.agents[0]).name).toBe("london Main");
  });

  test("editing back to the stored value clears the change", () => {
    const s = run(
      { type: "edit", agentId: "a1", field: "code", value: "UKX" },
      { type: "edit", agentId: "a1", field: "code", value: " UKLON1 " }
    );
    expect(s.staged.cells).toEqual({});
    expect(changeCount(s.staged)).toBe(0);
  });

  test("empty code and city are stored as null", () => {
    expect(normaliseCell("   ")).toBeNull();
    const s = run({ type: "edit", agentId: "a1", field: "code", value: "" });
    expect(s.staged.cells.a1).toEqual({ code: null });
    // Clearing a city that is already empty changes nothing.
    expect(run({ type: "edit", agentId: "a1", field: "city", value: " " }).staged.cells).toEqual({});
  });

  test("custom column values", () => {
    const s = run(
      { type: "edit", agentId: "a1", field: `c:${COL}`, value: "Desk 1" },
      { type: "edit", agentId: "a2", field: `c:${COL}`, value: "" }
    );
    expect(s.staged.cells).toEqual({ a1: { [`c:${COL}`]: "Desk 1" }, a2: { [`c:${COL}`]: null } });
    expect(effectiveValues(s, s.baseline.agents[1]).custom).toEqual({});
  });

  test("unknown agent or column is ignored", () => {
    const s0 = initialTableState(baseline());
    expect(tableReducer(s0, { type: "edit", agentId: "zz", field: "name", value: "x" })).toBe(s0);
    expect(tableReducer(s0, { type: "edit", agentId: "a1", field: "c:nope", value: "x" })).toBe(s0);
  });

  test("resolving a question stages import_note = null", () => {
    const s = run({ type: "resolve", agentId: "a3" });
    expect(s.staged.cells).toEqual({ a3: { import_note: null } });
    expect(effectiveValues(s, s.baseline.agents[2]).import_note).toBeNull();
    // An agent without a question: nothing to stage.
    expect(run({ type: "resolve", agentId: "a2" }).staged.cells).toEqual({});
  });

  test("discard drops everything", () => {
    const s = run(
      { type: "edit", agentId: "a1", field: "name", value: "X" },
      { type: "addColumn", column: { id: "new-1", label: "Location" } },
      { type: "discard" }
    );
    expect(changeCount(s.staged)).toBe(0);
    expect(effectiveColumns(s)).toEqual([{ id: COL, label: "Desk" }]);
  });
});

describe("custom columns", () => {
  test("add, type values, rename and delete a new column", () => {
    let s = run(
      { type: "addColumn", column: { id: "new-1", label: " Location " } },
      { type: "edit", agentId: "a1", field: "c:new-1", value: "Glasgow" }
    );
    expect(effectiveColumns(s).map((c) => c.label)).toEqual(["Desk", "Location"]);
    expect(changeCount(s.staged)).toBe(2);
    s = tableReducer(s, { type: "renameColumn", id: "new-1", label: "Town" });
    expect(s.staged.added).toEqual([{ id: "new-1", label: "Town" }]);
    expect(Object.keys(s.staged.renamed)).toHaveLength(0);
    s = tableReducer(s, { type: "deleteColumn", id: "new-1" });
    expect(s.staged.added).toEqual([]);
    expect(s.staged.cells).toEqual({});
    expect(changeCount(s.staged)).toBe(0);
  });

  test("rename a saved column; renaming back clears it", () => {
    let s = run({ type: "renameColumn", id: COL, label: "Counter" });
    expect(s.staged.renamed).toEqual({ [COL]: "Counter" });
    expect(effectiveColumns(s)[0].label).toBe("Counter");
    s = tableReducer(s, { type: "renameColumn", id: COL, label: "Desk" });
    expect(s.staged.renamed).toEqual({});
  });

  test("deleting a saved column drops its staged values and rename", () => {
    const s = run(
      { type: "edit", agentId: "a1", field: `c:${COL}`, value: "Desk 9" },
      { type: "edit", agentId: "a1", field: "name", value: "London" },
      { type: "renameColumn", id: COL, label: "Counter" },
      { type: "deleteColumn", id: COL }
    );
    expect(s.staged.deleted).toEqual([COL]);
    expect(s.staged.renamed).toEqual({});
    expect(s.staged.cells).toEqual({ a1: { name: "London" } });
    expect(effectiveColumns(s)).toEqual([]);
    expect(changeCount(s.staged)).toBe(2);
  });

  test("column label rules", () => {
    expect(columnLabelError("", [])).toBe("Column name is required.");
    expect(columnLabelError("x".repeat(41), [])).toMatch(/40 characters/);
    expect(columnLabelError("x".repeat(40), [])).toBeNull();
    expect(columnLabelError("location", ["Location"])).toMatch(/already a column/);
    expect(columnLabelError("city", [])).toMatch(/built-in/);
    expect(columnLabelError(" Location ", ["Desk"])).toBeNull();
  });

  test("at most 10 custom columns", () => {
    let s = initialTableState(baseline());
    for (let i = 0; i < MAX_CUSTOM_COLUMNS - 1; i++) {
      expect(canAddColumn(s)).toBe(true);
      s = tableReducer(s, { type: "addColumn", column: { id: `new-${i}`, label: `Col ${i}` } });
    }
    expect(effectiveColumns(s)).toHaveLength(MAX_CUSTOM_COLUMNS);
    expect(canAddColumn(s)).toBe(false);
    expect(validateTable(s)).toEqual([]);
    s = tableReducer(s, { type: "addColumn", column: { id: "new-x", label: "One too many" } });
    expect(validateTable(s).map((p) => p.message)).toContain("You can have at most 10 extra columns.");
  });
});

describe("layout", () => {
  const ids = [...BUILTIN_COLUMN_IDS, `c:${COL}`];

  test("default layout is the built-ins then custom columns", () => {
    expect(effectiveLayout(initialTableState(baseline()))).toEqual({ order: ids, widths: {}, hidden: [] });
  });

  test("normalise drops unknown ids, appends missing, clamps widths, never hides Agent", () => {
    const l = normaliseLayout(
      { order: ["status", "ghost", "code", "status"], widths: { code: 10, ghost: 100, name: 5000 }, hidden: ["name", "city", "ghost"] },
      ids
    );
    expect(l.order[0]).toBe("status");
    expect(l.order[1]).toBe("code");
    expect(l.order).toHaveLength(ids.length);
    expect(l.widths).toEqual({ code: 60, name: 800 });
    expect(l.hidden).toEqual(["city"]);
  });

  test("reorder is one change; moving back clears it", () => {
    const moved = [ids[1], ids[0], ...ids.slice(2)];
    let s = run({ type: "setLayout", layout: { order: moved, widths: {}, hidden: [] } });
    expect(changeCount(s.staged)).toBe(1);
    expect(effectiveLayout(s).order.slice(0, 2)).toEqual(["name", "code"]);
    s = tableReducer(s, { type: "setLayout", layout: { order: ids, widths: {}, hidden: [] } });
    expect(s.staged.layout).toBeNull();
  });

  test("a new column is placed at the end of the order", () => {
    const s = run({ type: "addColumn", column: { id: "new-1", label: "Location" } });
    expect(effectiveLayout(s).order.at(-1)).toBe("c:new-1");
    expect(s.staged.layout).toBeNull();
  });

  test("deleting a column that was moved in a staged layout keeps the layout sane", () => {
    const s = run(
      { type: "setLayout", layout: { order: [`c:${COL}`, ...BUILTIN_COLUMN_IDS], widths: { [`c:${COL}`]: 200 }, hidden: [] } },
      { type: "deleteColumn", id: COL }
    );
    // With the column gone the order is the default again, so no layout change remains.
    expect(s.staged.layout).toBeNull();
    expect(changeCount(s.staged)).toBe(1);
  });
});

describe("validation", () => {
  test("duplicate code among staged and saved values", () => {
    const s = run({ type: "edit", agentId: "a2", field: "code", value: "UKHABO" });
    const p = validateTable(s);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ agentId: "a2", field: "code" });
    expect(p[0].message).toBe('Fatima Abas: code "UKHABO" is already used by UKHABO.');
  });

  test("duplicate between two staged values flags both", () => {
    const s = run(
      { type: "edit", agentId: "a1", field: "code", value: "NEW" },
      { type: "edit", agentId: "a2", field: "code", value: "NEW" }
    );
    expect(validateTable(s).map((p) => p.agentId).sort()).toEqual(["a1", "a2"]);
  });

  test("swapping two codes is fine", () => {
    const s = run(
      { type: "edit", agentId: "a1", field: "code", value: "UKHABO" },
      { type: "edit", agentId: "a3", field: "code", value: "UKLON1" }
    );
    expect(validateTable(s)).toEqual([]);
  });

  test("codes are case-sensitive, as stored", () => {
    expect(validateTable(run({ type: "edit", agentId: "a2", field: "code", value: "ukhabo" }))).toEqual([]);
  });

  test("name is required", () => {
    const s = run({ type: "edit", agentId: "a1", field: "name", value: "   " });
    expect(validateTable(s)).toEqual([
      { message: "LONDON (UKLON1): name is required.", agentId: "a1", field: "name" },
    ]);
  });

  test("custom values are limited to 200 characters", () => {
    const ok = run({ type: "edit", agentId: "a1", field: `c:${COL}`, value: "x".repeat(200) });
    expect(validateTable(ok)).toEqual([]);
    const tooLong = run({ type: "edit", agentId: "a1", field: `c:${COL}`, value: "x".repeat(201) });
    expect(validateTable(tooLong)[0].message).toMatch(/Desk must be 200 characters/);
  });

  test("column labels clash", () => {
    const s = run({ type: "addColumn", column: { id: "new-1", label: "desk" } });
    expect(validateTable(s)[0].message).toMatch(/already a column called/);
  });
});

describe("save payload", () => {
  test("nothing staged", () => {
    expect(buildSavePayload(initialTableState(baseline()))).toEqual({
      columns: { add: [], rename: [], delete: [] },
      layout: null,
      agents: [],
    });
  });

  test("cells, columns and layout", () => {
    const s = run(
      { type: "addColumn", column: { id: "new-1", label: "Location" } },
      { type: "edit", agentId: "a1", field: "c:new-1", value: "Glasgow" },
      { type: "edit", agentId: "a1", field: "code", value: "" },
      { type: "edit", agentId: "a2", field: "name", value: "Fatima Abas Ltd" },
      { type: "edit", agentId: "a2", field: `c:${COL}`, value: null },
      { type: "resolve", agentId: "a3" },
      { type: "renameColumn", id: COL, label: "Counter" }
    );
    const p = buildSavePayload(s);
    expect(p.columns).toEqual({
      add: [{ key: "new-1", label: "Location" }],
      rename: [{ id: COL, label: "Counter" }],
      delete: [],
    });
    expect(p.agents).toEqual([
      { id: "a1", set: { code: null }, custom: { "new-1": "Glasgow" } },
      { id: "a2", set: { name: "Fatima Abas Ltd" }, custom: { [COL]: null } },
      { id: "a3", set: { import_note: null }, custom: {} },
    ]);
    // A new column means the stored order must include it.
    expect(p.layout?.column_order.at(-1)).toBe("c:new-1");
  });

  test("layout only", () => {
    const s = run({ type: "setLayout", layout: { order: ["status"], widths: { name: 300 }, hidden: ["city"] } });
    const p = buildSavePayload(s);
    expect(p.layout).toMatchObject({ column_widths: { name: 300 }, hidden_columns: ["city"] });
    expect(p.layout?.column_order[0]).toBe("status");
    expect(p.agents).toEqual([]);
  });
});

describe("load keeps staged changes that still apply", () => {
  test("edits survive a refetch; ones now stored, or for deleted agents, are dropped", () => {
    let s = run(
      { type: "edit", agentId: "a1", field: "name", value: "London" },
      { type: "edit", agentId: "a2", field: "city", value: "York" },
      { type: "edit", agentId: "a3", field: "name", value: "Habo" }
    );
    const fresh = baseline();
    fresh.agents = fresh.agents.filter((a) => a.id !== "a3");
    fresh.agents[1] = { ...fresh.agents[1], city: "York" };
    s = tableReducer(s, { type: "load", baseline: fresh });
    expect(s.staged.cells).toEqual({ a1: { name: "London" } });
  });

  test("a deleted column's staged values are dropped", () => {
    let s = run({ type: "edit", agentId: "a1", field: `c:${COL}`, value: "x" });
    s = tableReducer(s, { type: "load", baseline: { ...baseline(), columns: [] } });
    expect(s.staged.cells).toEqual({});
  });
});

describe("mergeCustomValues (Add/Edit agent modals)", () => {
  test("sets, trims and clears the form's columns, keeps other stored keys", () => {
    const cols = [{ id: "c1", label: "Location" }, { id: "c2", label: "Desk" }];
    expect(
      mergeCustomValues({ c1: "Old", c2: "Desk 1", other: "kept" }, cols, { c1: "  Glasgow ", c2: "  " })
    ).toEqual({ c1: "Glasgow", other: "kept" });
    expect(mergeCustomValues(null, cols, {})).toEqual({});
    expect(mergeCustomValues({}, cols, { c1: "x".repeat(250) }).c1).toHaveLength(200);
  });
});

describe("search, paging, errors", () => {
  test("search matches name, code, city and custom values", () => {
    const row = { name: "Fatima Abas", code: null, city: "Leeds", custom: { x: "Glasgow branch" } };
    expect(rowMatchesQuery(row, "leeds")).toBe(true);
    expect(rowMatchesQuery(row, "GLASGOW")).toBe(true);
    expect(rowMatchesQuery(row, "manchester")).toBe(false);
    expect(rowMatchesQuery(row, "")).toBe(true);
  });

  test("page summary", () => {
    expect(pageSummary(1, 15, 52)).toEqual({ page: 2, pageCount: 4, from: 16, to: 30, total: 52 });
    expect(pageSummary(3, 15, 52)).toMatchObject({ from: 46, to: 52 });
    expect(pageSummary(9, 15, 52).page).toBe(4);
    expect(pageSummary(0, 15, 0)).toEqual({ page: 1, pageCount: 1, from: 0, to: 0, total: 0 });
  });

  test("save errors", () => {
    expect(
      saveErrorMessage({ code: "23505", message: 'duplicate key value violates unique constraint "agents_org_code_key"' })
    ).toBe("Another agent already uses one of these codes.");
    expect(saveErrorMessage({ code: "PGRST202", message: "x" })).toMatch(/database update/);
    expect(saveErrorMessage({ code: "P0001", message: "Fatima Abas: name is required." })).toBe(
      "Fatima Abas: name is required."
    );
  });
});
