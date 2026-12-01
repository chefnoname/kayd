/**
 * The Agents table's staged changes: cell edits, custom columns and the
 * column layout are kept here until the user presses "Save changes", then
 * sent in one call to public.save_agents_table() (migration 025).
 * Pure functions: no React, no Supabase, no AG Grid.
 */

import { agentMatchesQuery } from "@/lib/agent-search";

// ── Columns ────────────────────────────────────────────────────────────────

/** Grid column ids of the built-in columns, in their default order. */
export const BUILTIN_COLUMN_IDS = [
  "code",
  "name",
  "city",
  "company",
  "owes",
  "pl",
  "created",
  "status",
] as const;
export type BuiltinColumnId = (typeof BUILTIN_COLUMN_IDS)[number];

export const BUILTIN_LABELS: Record<BuiltinColumnId, string> = {
  code: "Code",
  name: "Agent",
  city: "City",
  company: "Company",
  owes: "Owes",
  pl: "Rate P/L",
  created: "Date Added",
  status: "Status",
};

/** The pinned "More Info" column: never moved, hidden, edited or saved in the layout. */
export const ACTIONS_COLUMN_ID = "actions";
/** The one built-in column that cannot be hidden. */
export const ALWAYS_VISIBLE_COLUMN_ID = "name";

export const MAX_CUSTOM_COLUMNS = 10;
export const COLUMN_LABEL_MAX = 40;
export const CUSTOM_VALUE_MAX = 200;

export interface CustomColumn {
  /** uuid once saved; "new-…" while only staged. */
  id: string;
  label: string;
}

/** Grid column id of a custom column. */
export const customColId = (id: string): `c:${string}` => `c:${id}`;
export const isCustomColId = (colId: string) => colId.startsWith("c:");
export const customIdOf = (colId: string) => colId.slice(2);

/** Built-in fields an inline edit can change. */
export type TextField = "code" | "name" | "city";
/** A staged cell: a text field, the import question, or a custom column ("c:<id>"). */
export type CellField = TextField | "import_note" | `c:${string}`;

export const EDITABLE_BUILTINS: readonly TextField[] = ["code", "name", "city"];

// ── Layout ─────────────────────────────────────────────────────────────────

export interface TableLayout {
  /** Grid column ids, left to right (the actions column is not included). */
  order: string[];
  /** Widths in px of columns the user resized. */
  widths: Record<string, number>;
  /** Grid column ids that are hidden. */
  hidden: string[];
}

export const MIN_COLUMN_WIDTH = 60;
export const MAX_COLUMN_WIDTH = 800;

/**
 * A layout that fits the given columns: unknown ids dropped, missing ones
 * appended in their default order, widths clamped, Agent never hidden.
 */
export function normaliseLayout(
  layout: Partial<TableLayout> | null | undefined,
  columnIds: string[]
): TableLayout {
  const known = new Set(columnIds);
  const order: string[] = [];
  for (const id of Array.isArray(layout?.order) ? layout!.order : []) {
    if (typeof id === "string" && known.has(id) && !order.includes(id)) order.push(id);
  }
  for (const id of columnIds) if (!order.includes(id)) order.push(id);

  const widths: Record<string, number> = {};
  const rawWidths = layout?.widths && typeof layout.widths === "object" ? layout.widths : {};
  for (const [id, w] of Object.entries(rawWidths)) {
    if (!known.has(id) || typeof w !== "number" || !Number.isFinite(w)) continue;
    widths[id] = Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, w)));
  }

  const hidden = (Array.isArray(layout?.hidden) ? layout!.hidden : []).filter(
    (id, i, all) =>
      typeof id === "string" && known.has(id) && id !== ALWAYS_VISIBLE_COLUMN_ID && all.indexOf(id) === i
  );
  // Stored in column order so equal layouts compare equal.
  hidden.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return { order, widths, hidden };
}

export function layoutsEqual(a: TableLayout, b: TableLayout): boolean {
  if (a.order.join("\u0000") !== b.order.join("\u0000")) return false;
  if (a.hidden.join("\u0000") !== b.hidden.join("\u0000")) return false;
  const ak = Object.keys(a.widths).sort();
  const bk = Object.keys(b.widths).sort();
  if (ak.join("\u0000") !== bk.join("\u0000")) return false;
  return ak.every((k) => a.widths[k] === b.widths[k]);
}

// ── State ──────────────────────────────────────────────────────────────────

/** The stored values of an agent that the table can change. */
export interface BaseAgent {
  id: string;
  name: string;
  code: string | null;
  city: string | null;
  import_note: string | null;
  /** Custom column id → value. */
  custom_values: Record<string, string>;
}

export interface Baseline {
  agents: BaseAgent[];
  columns: CustomColumn[];
  /** As stored (normalised against `columns` when read). */
  layout: Partial<TableLayout> | null;
}

export interface Staged {
  /** agent id → field → new value (null clears it). Only real changes are kept. */
  cells: Record<string, Record<string, string | null>>;
  added: CustomColumn[];
  /** Saved column id → new label. */
  renamed: Record<string, string>;
  /** Saved column ids to delete. */
  deleted: string[];
  /** Set only when the user moved, resized, hid or showed a column. */
  layout: TableLayout | null;
}

export interface TableState {
  baseline: Baseline;
  staged: Staged;
}

export const emptyStaged = (): Staged => ({
  cells: {},
  added: [],
  renamed: {},
  deleted: [],
  layout: null,
});

export const initialTableState = (baseline: Baseline): TableState => ({
  baseline,
  staged: emptyStaged(),
});

export type TableAction =
  /**
   * New data from the server. Staged changes that still apply are kept (an
   * agent added or deleted elsewhere must not throw the user's edits away);
   * ones that now match the stored value, or point at rows or columns that
   * no longer exist, are dropped.
   */
  | { type: "load"; baseline: Baseline }
  | { type: "edit"; agentId: string; field: CellField; value: string | null }
  | { type: "resolve"; agentId: string }
  | { type: "addColumn"; column: CustomColumn }
  | { type: "renameColumn"; id: string; label: string }
  | { type: "deleteColumn"; id: string }
  | { type: "setLayout"; layout: TableLayout }
  | { type: "discard" };

/** Trim; empty becomes null. Casing is never changed. */
export function normaliseCell(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  return v === "" ? null : v;
}

export function storedValue(agent: BaseAgent, field: CellField): string | null {
  if (isCustomColId(field)) return agent.custom_values[customIdOf(field)] ?? null;
  return (agent as unknown as Record<string, string | null>)[field] ?? null;
}

/** Custom columns as the user currently sees them (renames applied, deletes removed, new ones added). */
export function effectiveColumns(state: TableState): CustomColumn[] {
  const { baseline, staged } = state;
  return [
    ...baseline.columns
      .filter((c) => !staged.deleted.includes(c.id))
      .map((c) => (staged.renamed[c.id] ? { ...c, label: staged.renamed[c.id] } : c)),
    ...staged.added,
  ];
}

/** Every grid column id that can be moved, in default order. */
export function columnIdsOf(columns: CustomColumn[]): string[] {
  return [...BUILTIN_COLUMN_IDS, ...columns.map((c) => customColId(c.id))];
}

export function effectiveLayout(state: TableState): TableLayout {
  const ids = columnIdsOf(effectiveColumns(state));
  return normaliseLayout(state.staged.layout ?? state.baseline.layout, ids);
}

function columnExists(state: TableState, id: string): boolean {
  return effectiveColumns(state).some((c) => c.id === id);
}

function setCell(staged: Staged, agentId: string, field: string, value: string | null, stored: string | null): Staged {
  const row = { ...(staged.cells[agentId] ?? {}) };
  if (value === stored) delete row[field];
  else row[field] = value;
  const cells = { ...staged.cells };
  if (Object.keys(row).length) cells[agentId] = row;
  else delete cells[agentId];
  return { ...staged, cells };
}

function dropField(cells: Staged["cells"], field: string): Staged["cells"] {
  const out: Staged["cells"] = {};
  for (const [agentId, row] of Object.entries(cells)) {
    const { [field]: _gone, ...rest } = row;
    void _gone;
    if (Object.keys(rest).length) out[agentId] = rest;
  }
  return out;
}

/** Re-check a staged layout after the columns changed: drop it if it now matches the stored one. */
function settleLayout(state: TableState): TableState {
  if (!state.staged.layout) return state;
  const ids = columnIdsOf(effectiveColumns(state));
  const staged = normaliseLayout(state.staged.layout, ids);
  const stored = normaliseLayout(state.baseline.layout, ids);
  return {
    ...state,
    staged: { ...state.staged, layout: layoutsEqual(staged, stored) ? null : staged },
  };
}

export function tableReducer(state: TableState, action: TableAction): TableState {
  switch (action.type) {
    case "load": {
      const { baseline } = action;
      const old = state.staged;
      const savedIds = new Set(baseline.columns.map((c) => c.id));
      const staged: Staged = {
        cells: {},
        added: old.added,
        renamed: Object.fromEntries(
          Object.entries(old.renamed).filter(([id, label]) => {
            const col = baseline.columns.find((c) => c.id === id);
            return col && col.label !== label;
          })
        ),
        deleted: old.deleted.filter((id) => savedIds.has(id)),
        layout: old.layout,
      };
      let next: TableState = { baseline, staged };
      const live = new Set<string>(effectiveColumns(next).map((c) => customColId(c.id)));
      for (const agent of baseline.agents) {
        for (const [field, value] of Object.entries(old.cells[agent.id] ?? {})) {
          if (isCustomColId(field) && !live.has(field)) continue;
          next = { ...next, staged: setCell(next.staged, agent.id, field, value, storedValue(agent, field as CellField)) };
        }
      }
      return settleLayout(next);
    }

    case "edit": {
      const agent = state.baseline.agents.find((a) => a.id === action.agentId);
      if (!agent) return state;
      if (isCustomColId(action.field) && !columnExists(state, customIdOf(action.field))) return state;
      const value = normaliseCell(action.value);
      return {
        ...state,
        staged: setCell(state.staged, agent.id, action.field, value, storedValue(agent, action.field)),
      };
    }

    case "resolve": {
      const agent = state.baseline.agents.find((a) => a.id === action.agentId);
      if (!agent) return state;
      return {
        ...state,
        staged: setCell(state.staged, agent.id, "import_note", null, storedValue(agent, "import_note")),
      };
    }

    case "addColumn": {
      const label = action.column.label.trim();
      if (columnExists(state, action.column.id)) return state;
      return {
        ...state,
        staged: { ...state.staged, added: [...state.staged.added, { id: action.column.id, label }] },
      };
    }

    case "renameColumn": {
      const label = action.label.trim();
      const { staged } = state;
      if (staged.added.some((c) => c.id === action.id)) {
        return {
          ...state,
          staged: {
            ...staged,
            added: staged.added.map((c) => (c.id === action.id ? { ...c, label } : c)),
          },
        };
      }
      const saved = state.baseline.columns.find((c) => c.id === action.id);
      if (!saved || staged.deleted.includes(saved.id)) return state;
      const renamed = { ...staged.renamed };
      if (label === saved.label) delete renamed[saved.id];
      else renamed[saved.id] = label;
      return { ...state, staged: { ...staged, renamed } };
    }

    case "deleteColumn": {
      const { staged } = state;
      const field = customColId(action.id);
      if (staged.added.some((c) => c.id === action.id)) {
        return settleLayout({
          ...state,
          staged: {
            ...staged,
            added: staged.added.filter((c) => c.id !== action.id),
            cells: dropField(staged.cells, field),
          },
        });
      }
      if (!state.baseline.columns.some((c) => c.id === action.id) || staged.deleted.includes(action.id)) {
        return state;
      }
      const { [action.id]: _rename, ...renamed } = staged.renamed;
      void _rename;
      return settleLayout({
        ...state,
        staged: {
          ...staged,
          deleted: [...staged.deleted, action.id],
          renamed,
          cells: dropField(staged.cells, field),
        },
      });
    }

    case "setLayout": {
      const ids = columnIdsOf(effectiveColumns(state));
      const next = normaliseLayout(action.layout, ids);
      const stored = normaliseLayout(state.baseline.layout, ids);
      return {
        ...state,
        staged: { ...state.staged, layout: layoutsEqual(next, stored) ? null : next },
      };
    }

    case "discard":
      return { ...state, staged: emptyStaged() };

    default:
      return state;
  }
}

/** How many separate changes are waiting to be saved. */
export function changeCount(staged: Staged): number {
  let n = 0;
  for (const row of Object.values(staged.cells)) n += Object.keys(row).length;
  n += staged.added.length + Object.keys(staged.renamed).length + staged.deleted.length;
  if (staged.layout) n += 1;
  return n;
}

// ── Effective rows ─────────────────────────────────────────────────────────

export interface EffectiveValues {
  name: string;
  code: string | null;
  city: string | null;
  import_note: string | null;
  /** Custom column id → value (current columns only). */
  custom: Record<string, string>;
}

export function effectiveValues(state: TableState, agent: BaseAgent): EffectiveValues {
  const cells = state.staged.cells[agent.id] ?? {};
  const pick = (f: CellField) => (f in cells ? cells[f] : storedValue(agent, f));
  const custom: Record<string, string> = {};
  for (const col of effectiveColumns(state)) {
    const v = pick(customColId(col.id));
    if (v != null) custom[col.id] = v;
  }
  return {
    name: pick("name") ?? "",
    code: pick("code"),
    city: pick("city"),
    import_note: pick("import_note"),
    custom,
  };
}

// ── Validation ─────────────────────────────────────────────────────────────

export interface Problem {
  message: string;
  agentId?: string;
  field?: CellField;
  columnId?: string;
}

/** Error for a proposed column label, or null when it is fine. */
export function columnLabelError(
  label: string,
  otherLabels: string[]
): string | null {
  const v = label.trim();
  if (!v) return "Column name is required.";
  if (v.length > COLUMN_LABEL_MAX) return `Column name must be ${COLUMN_LABEL_MAX} characters or fewer.`;
  const lower = v.toLowerCase();
  if (Object.values(BUILTIN_LABELS).some((l) => l.toLowerCase() === lower)) {
    return `"${v}" is already a built-in column.`;
  }
  if (otherLabels.some((l) => l.trim().toLowerCase() === lower)) {
    return `There is already a column called "${v}".`;
  }
  return null;
}

/** Whether another custom column can be added. */
export function canAddColumn(state: TableState): boolean {
  return effectiveColumns(state).length < MAX_CUSTOM_COLUMNS;
}

const who = (agent: BaseAgent) => (agent.code ? `${agent.name} (${agent.code})` : agent.name);

/**
 * Everything that would make the save fail, worded for staff. Checks only
 * what the user changed, against the stored values of everything else.
 */
export function validateTable(state: TableState): Problem[] {
  const problems: Problem[] = [];
  const cols = effectiveColumns(state);

  // Columns
  if (cols.length > MAX_CUSTOM_COLUMNS) {
    problems.push({ message: `You can have at most ${MAX_CUSTOM_COLUMNS} extra columns.` });
  }
  cols.forEach((c) => {
    const others = cols.filter((o) => o.id !== c.id).map((o) => o.label);
    const err = columnLabelError(c.label, others);
    if (err) problems.push({ message: `Column "${c.label}": ${err}`, columnId: c.id });
  });

  // Cells
  const codes = new Map<string, { agent: BaseAgent; staged: boolean }[]>();
  for (const agent of state.baseline.agents) {
    const cells = state.staged.cells[agent.id] ?? {};
    const v = effectiveValues(state, agent);
    if ("name" in cells && !v.name) {
      problems.push({ message: `${who(agent)}: name is required.`, agentId: agent.id, field: "name" });
    }
    for (const [field, value] of Object.entries(cells)) {
      if (value != null && isCustomColId(field) && value.length > CUSTOM_VALUE_MAX) {
        const label = cols.find((c) => customColId(c.id) === field)?.label ?? "Column";
        problems.push({
          message: `${who(agent)}: ${label} must be ${CUSTOM_VALUE_MAX} characters or fewer.`,
          agentId: agent.id,
          field: field as CellField,
        });
      }
      if (value != null && !isCustomColId(field) && value.length > CUSTOM_VALUE_MAX) {
        problems.push({
          message: `${who(agent)}: ${field} must be ${CUSTOM_VALUE_MAX} characters or fewer.`,
          agentId: agent.id,
          field: field as CellField,
        });
      }
    }
    if (v.code) {
      const list = codes.get(v.code) ?? [];
      list.push({ agent, staged: "code" in cells });
      codes.set(v.code, list);
    }
  }
  // Codes are compared exactly as stored (case-sensitive), like the unique index.
  for (const [code, list] of codes) {
    if (list.length < 2 || !list.some((x) => x.staged)) continue;
    for (const { agent, staged } of list) {
      if (!staged) continue;
      const others = list.filter((x) => x.agent.id !== agent.id).map((x) => x.agent.name);
      problems.push({
        message: `${agent.name}: code "${code}" is already used by ${others.join(", ")}.`,
        agentId: agent.id,
        field: "code",
      });
    }
  }
  return problems;
}

// ── Save payload ───────────────────────────────────────────────────────────

export interface SavePayload {
  columns: {
    /** `key` is the staged id; the server returns the uuid it was given. */
    add: { key: string; label: string }[];
    rename: { id: string; label: string }[];
    delete: string[];
  };
  /** Sent when the layout or the set of columns changed. Column ids use the staged keys for new columns. */
  layout: { column_order: string[]; column_widths: Record<string, number>; hidden_columns: string[] } | null;
  agents: {
    id: string;
    set: Partial<Record<"code" | "name" | "city" | "import_note", string | null>>;
    /** Custom column id (or staged key) → value; null removes it. */
    custom: Record<string, string | null>;
  }[];
}

export function buildSavePayload(state: TableState): SavePayload {
  const { staged } = state;
  const agents: SavePayload["agents"] = [];
  for (const agent of state.baseline.agents) {
    const cells = staged.cells[agent.id];
    if (!cells) continue;
    const set: SavePayload["agents"][number]["set"] = {};
    const custom: Record<string, string | null> = {};
    for (const [field, value] of Object.entries(cells)) {
      if (isCustomColId(field)) custom[customIdOf(field)] = value;
      else set[field as "code" | "name" | "city" | "import_note"] = value;
    }
    agents.push({ id: agent.id, set, custom });
  }
  const columnsChanged = staged.added.length > 0 || staged.deleted.length > 0;
  const layout = staged.layout || columnsChanged ? effectiveLayout(state) : null;
  return {
    columns: {
      add: staged.added.map((c) => ({ key: c.id, label: c.label.trim() })),
      rename: Object.entries(staged.renamed).map(([id, label]) => ({ id, label: label.trim() })),
      delete: [...staged.deleted],
    },
    layout: layout
      ? { column_order: layout.order, column_widths: layout.widths, hidden_columns: layout.hidden }
      : null,
    agents,
  };
}

// ── Add / Edit agent modals ────────────────────────────────────────────────

/**
 * custom_values to store from the Add/Edit agent form: the form's fields for
 * the given columns (trimmed; empty removes the value), keeping values of any
 * other keys already stored.
 */
export function mergeCustomValues(
  existing: Record<string, string> | null | undefined,
  columns: CustomColumn[],
  form: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = { ...(existing ?? {}) };
  for (const c of columns) {
    const v = normaliseCell(form[c.id]);
    if (v == null) delete out[c.id];
    else out[c.id] = v.slice(0, CUSTOM_VALUE_MAX);
  }
  return out;
}

// ── Search ─────────────────────────────────────────────────────────────────

/** Search box match: name, city, code, or any custom column value. */
export function rowMatchesQuery(
  row: { name: string; code?: string | null; city?: string | null; custom?: Record<string, string> },
  query: string
): boolean {
  if (agentMatchesQuery(row, query)) return true;
  const q = query.trim().toLowerCase();
  return Object.values(row.custom ?? {}).some((v) => v.toLowerCase().includes(q));
}

// ── Pagination footer ──────────────────────────────────────────────────────

/** "Showing 16–30 of 52 agents" / "Page 2 of 4" from a 0-based page index. */
export function pageSummary(pageIndex: number, pageSize: number, total: number) {
  const pageCount = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const page = Math.min(Math.max(0, Math.floor(pageIndex) || 0), pageCount - 1) + 1;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return { page, pageCount, from, to, total };
}

// ── Save errors ────────────────────────────────────────────────────────────

/** Plain-English message for an error from save_agents_table(). */
export function saveErrorMessage(error: { code?: string; message: string }): string {
  if (error.code === "23505" && error.message.includes("agents_org_code_key")) {
    return "Another agent already uses one of these codes.";
  }
  if (error.code === "PGRST202" || error.code === "42883") {
    return "Saving the table needs a database update that has not been applied yet.";
  }
  return error.message;
}
