"use client";

/**
 * The Agents table, on AG Grid Community. Loaded only by the Agents page
 * (next/dynamic, ssr: false), so no other route ships AG Grid.
 *
 * The grid never writes anything: edits, column moves and resizes are handed
 * to the page, which stages them (agentTableModel) and passes the effective
 * rows, columns and layout back in.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgGridReact } from "ag-grid-react";
import {
  CellStyleModule,
  ClientSideRowModelModule,
  ColumnApiModule,
  ExternalFilterModule,
  ModuleRegistry,
  PaginationModule,
  RowStyleModule,
  TextEditorModule,
  ValidationModule,
  type CellClassParams,
  type CellClickedEvent,
  type CellKeyDownEvent,
  type ColDef,
  type ColumnMovedEvent,
  type ColumnResizedEvent,
  type GridApi,
  type ICellRendererParams,
  type IRowNode,
  type RowClassParams,
  type SuppressKeyboardEventParams,
  type ValueSetterParams,
} from "ag-grid-community";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatLongDate } from "@/lib/utils";
import { formatAgentBalance } from "@/lib/cash-day";
import { useMoney } from "@/lib/use-money";
import { AGENTS_PAGE_SIZE } from "@/lib/paginate";
import { UNCOLLECTED_BALANCE_THRESHOLD } from "@/lib/constants";
import type { AgentFilter } from "./AgentSearchBar";
import { ImportNoteButton } from "./ImportNoteButton";
import { importNoteOf } from "./importQuestions";
import { kaydGridTheme } from "@/components/shared/kaydGridTheme";
import {
  ACTIONS_COLUMN_ID,
  BUILTIN_LABELS,
  CUSTOM_VALUE_MAX,
  customColId,
  isCustomColId,
  pageSummary,
  rowMatchesQuery,
  type CellField,
  type CustomColumn,
  type TableLayout,
} from "./agentTableModel";
import styles from "./AgentGrid.module.css";

ModuleRegistry.registerModules([
  ClientSideRowModelModule,
  ColumnApiModule,
  PaginationModule,
  TextEditorModule,
  ExternalFilterModule,
  CellStyleModule,
  RowStyleModule,
  // Warns in development about options that need a module not registered here.
  ...(process.env.NODE_ENV !== "production" ? [ValidationModule] : []),
]);

/** One row as the grid shows it: stored values with staged changes applied. */
export interface GridRow {
  id: string;
  name: string;
  code: string | null;
  city: string | null;
  import_note: string | null;
  custom: Record<string, string>;
  company: string | null;
  balance_usd: number;
  profit_loss: number | null;
  pl_change_today: number | null;
  created_at: string;
  status: "active" | "inactive";
  last_agent_deposit: string | null;
  /** Fields with a staged change ("code", "name", "city", "import_note", "c:<id>"). */
  changed: string[];
  /** Field → problem that blocks saving. */
  problems: Record<string, string>;
}

export interface AgentGridProps {
  rows: GridRow[];
  columns: CustomColumn[];
  layout: TableLayout;
  /** False until migration 025 is applied: no inline editing then. */
  editable: boolean;
  query: string;
  filter: AgentFilter;
  today: string;
  onEdit: (agentId: string, field: CellField, value: string | null) => void;
  onResolve: (agentId: string) => void;
  onLayoutChange: (layout: TableLayout) => void;
  onOpenAgent: (agentId: string) => void;
  onReady?: () => void;
}

interface GridContext {
  onResolve: (agentId: string) => void;
  onOpenAgent: (agentId: string) => void;
  editable: boolean;
}

// With More Info (115) these fill the ~1130px grid of a 1440px-wide desktop
// without a sideways scroll; extra columns scroll sideways.
const DEFAULT_WIDTHS: Record<string, number> = {
  code: 100,
  name: 185,
  city: 120,
  company: 120,
  owes: 170,
  pl: 130,
  created: 140,
  status: 95,
};
const CUSTOM_WIDTH = 150;
/** Clicking these cells opens the agent, like clicking the row used to. */
const OPENS_AGENT = new Set(["company", "owes", "pl", "created", "status"]);

// ── Cell renderers ─────────────────────────────────────────────────────────

function balanceVariant(balance: number): "default" | "secondary" | "destructive" {
  if (balance === 0) return "secondary";
  if (balance >= UNCOLLECTED_BALANCE_THRESHOLD) return "destructive";
  return "default";
}

function balanceClass(balance: number): string {
  if (balance === 0) return styles.green;
  if (balance >= UNCOLLECTED_BALANCE_THRESHOLD) return styles.red;
  return styles.amber;
}

function TextCell(p: ICellRendererParams<GridRow, string | null> & { field: string; strong?: boolean }) {
  const problem = p.data?.problems[p.field];
  const value = p.value ?? "";
  return (
    <span
      className={`${styles.text} ${p.strong ? styles.strong : ""} ${value ? "" : styles.muted}`}
      title={problem ?? undefined}
    >
      {value || "—"}
    </span>
  );
}

function NameCell(p: ICellRendererParams<GridRow, string> & { context: GridContext }) {
  const row = p.data;
  if (!row) return null;
  const note = importNoteOf(row);
  const problem = row.problems.name;
  return (
    <span className={styles.nameWrap}>
      <span className={`${styles.text} ${styles.strong}`} title={problem ?? undefined}>
        {row.name || "—"}
      </span>
      {note && (
        <ImportNoteButton
          note={note}
          onResolve={p.context.editable ? () => p.context.onResolve(row.id) : undefined}
        />
      )}
    </span>
  );
}

function OwesCell(p: ICellRendererParams<GridRow, number>) {
  const money = useMoney();
  const balance = p.value ?? 0;
  return (
    <Badge variant={balanceVariant(balance)} className={balanceClass(balance)}>
      {formatAgentBalance(balance, (n) => money.format(n, "USD"))}
    </Badge>
  );
}

function ProfitLossCell(p: ICellRendererParams<GridRow, number | null>) {
  // Rate P/L is computed in USD; only its display follows the switch.
  const money = useMoney();
  const value = p.value ?? null;
  const changeToday = p.data?.pl_change_today ?? null;
  let main;
  if (value == null || Math.abs(value) < 0.005) {
    main = <span className={styles.plNeutral}>{money.format(0, "USD")}</span>;
  } else if (value > 0) {
    main = (
      <span className={`${styles.plPill} ${styles.plProfit}`}>
        {money.format(value, "USD", { signed: true })}
      </span>
    );
  } else {
    main = <span className={`${styles.plPill} ${styles.plLoss}`}>{money.format(value, "USD")}</span>;
  }
  // Day-on-day move from the stored snapshot, e.g. "+$9.00 today".
  const showChange = changeToday != null && Math.abs(changeToday) >= 0.005;
  return (
    <span className={styles.plCell}>
      {main}
      {showChange && (
        <span className={`${styles.plChange} ${changeToday > 0 ? styles.plProfit : styles.plLoss}`}>
          {money.format(changeToday, "USD", { signed: true })} today
        </span>
      )}
    </span>
  );
}

function StatusCell(p: ICellRendererParams<GridRow, string>) {
  const inactive = p.value === "inactive";
  return (
    <span className={`${styles.statusPill} ${inactive ? styles.statusInactive : styles.statusActive}`}>
      {p.value}
    </span>
  );
}

function ActionsCell(p: ICellRendererParams<GridRow> & { context: GridContext }) {
  const id = p.data?.id;
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={(e) => {
        e.stopPropagation();
        if (id) p.context.onOpenAgent(id);
      }}
    >
      More Info
    </Button>
  );
}

function NoRows() {
  return <div className={styles.noRows}>No agents match your search.</div>;
}

// ── Grid ───────────────────────────────────────────────────────────────────

/** Let a focused button inside a cell (the "?" or More Info) handle its own keys. */
function keysForInnerButtons(p: SuppressKeyboardEventParams) {
  const target = p.event.target as HTMLElement | null;
  return !!target && target.tagName === "BUTTON";
}

export default function AgentGrid({
  rows,
  columns,
  layout,
  editable,
  query,
  filter,
  today,
  onEdit,
  onResolve,
  onLayoutChange,
  onOpenAgent,
  onReady,
}: AgentGridProps) {
  const apiRef = useRef<GridApi<GridRow> | null>(null);
  const [paging, setPaging] = useState({ index: 0, total: 0 });

  // Callbacks the grid holds on to read the latest props through refs.
  const latest = useRef({ query, filter, today, layout, onEdit, onLayoutChange });
  latest.current = { query, filter, today, layout, onEdit, onLayoutChange };

  const context = useMemo<GridContext>(
    () => ({ onResolve, onOpenAgent, editable }),
    [onResolve, onOpenAgent, editable]
  );

  const setter = useCallback(
    (field: CellField) => (p: ValueSetterParams<GridRow>) => {
      if (p.data) latest.current.onEdit(p.data.id, field, (p.newValue as string | null) ?? null);
      // The page re-renders the row from the staged state.
      return false;
    },
    []
  );

  const columnDefs = useMemo<ColDef<GridRow>[]>(() => {
    const changed = (field: string) => (p: CellClassParams<GridRow>) =>
      !!p.data && (p.data.changed.includes(field) || (field === "name" && p.data.changed.includes("import_note")));
    const invalid = (field: string) => (p: CellClassParams<GridRow>) => !!p.data?.problems[field];
    const classRules = (field: string) => ({
      [styles.changed]: changed(field),
      [styles.invalid]: invalid(field),
    });
    const editor = {
      cellEditor: "agTextCellEditor",
      cellEditorParams: { maxLength: CUSTOM_VALUE_MAX },
    };

    const defs: Record<string, ColDef<GridRow>> = {
      code: {
        colId: "code",
        headerName: BUILTIN_LABELS.code,
        field: "code",
        editable,
        valueSetter: setter("code"),
        cellRenderer: TextCell,
        cellRendererParams: { field: "code" },
        cellClass: styles.codeCell,
        cellClassRules: classRules("code"),
        ...editor,
      },
      name: {
        colId: "name",
        headerName: BUILTIN_LABELS.name,
        field: "name",
        editable,
        valueSetter: setter("name"),
        cellRenderer: NameCell,
        cellClassRules: classRules("name"),
        suppressKeyboardEvent: keysForInnerButtons,
        ...editor,
      },
      city: {
        colId: "city",
        headerName: BUILTIN_LABELS.city,
        field: "city",
        editable,
        valueSetter: setter("city"),
        cellRenderer: TextCell,
        cellRendererParams: { field: "city" },
        cellClassRules: classRules("city"),
        ...editor,
      },
      company: {
        colId: "company",
        headerName: BUILTIN_LABELS.company,
        field: "company",
        cellRenderer: TextCell,
        cellRendererParams: { field: "company", strong: true },
      },
      owes: {
        colId: "owes",
        headerName: BUILTIN_LABELS.owes,
        field: "balance_usd",
        cellRenderer: OwesCell,
      },
      pl: {
        colId: "pl",
        headerName: BUILTIN_LABELS.pl,
        field: "profit_loss",
        cellRenderer: ProfitLossCell,
      },
      created: {
        colId: "created",
        headerName: BUILTIN_LABELS.created,
        field: "created_at",
        valueFormatter: (p) => (p.value ? formatLongDate(new Date(p.value as string)) : ""),
      },
      status: {
        colId: "status",
        headerName: BUILTIN_LABELS.status,
        field: "status",
        cellRenderer: StatusCell,
      },
    };
    for (const col of columns) {
      const id = customColId(col.id);
      defs[id] = {
        colId: id,
        headerName: col.label,
        valueGetter: (p) => p.data?.custom[col.id] ?? null,
        editable,
        valueSetter: setter(id as CellField),
        cellRenderer: TextCell,
        cellRendererParams: { field: id },
        cellClassRules: classRules(id),
        ...editor,
      };
    }

    // Order, widths and visibility come from the (staged) layout, so moving a
    // column, Discard and Save all go through the same path.
    const ordered: ColDef<GridRow>[] = layout.order
      .filter((id) => defs[id])
      .map((id) => ({
        ...defs[id],
        width: layout.widths[id] ?? (isCustomColId(id) ? CUSTOM_WIDTH : DEFAULT_WIDTHS[id]),
        hide: layout.hidden.includes(id),
      }));

    ordered.push({
      colId: ACTIONS_COLUMN_ID,
      headerName: "",
      pinned: "right",
      lockPinned: true,
      lockPosition: "right",
      suppressMovable: true,
      resizable: false,
      sortable: false,
      width: 115,
      cellRenderer: ActionsCell,
      cellClass: styles.actionsCell,
      suppressKeyboardEvent: keysForInnerButtons,
    });
    return ordered;
  }, [columns, layout, editable, setter]);

  const defaultColDef = useMemo<ColDef<GridRow>>(
    () => ({ sortable: true, resizable: true, minWidth: 60, suppressHeaderMenuButton: true }),
    []
  );

  // Search box and status filter.
  const isExternalFilterPresent = useCallback(
    () => latest.current.query.trim() !== "" || latest.current.filter !== "all",
    []
  );
  const doesExternalFilterPass = useCallback((node: IRowNode<GridRow>) => {
    const a = node.data;
    if (!a) return false;
    const { query: q, filter: f, today: t } = latest.current;
    if (!rowMatchesQuery(a, q)) return false;
    switch (f) {
      case "in_debt":
        return a.status === "active" && a.balance_usd > 0;
      case "settled_today":
        return a.last_agent_deposit === t;
      case "inactive":
        return a.status === "inactive";
      default:
        return true;
    }
  }, []);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    api.onFilterChanged();
    // New search or filter: back to page 1.
    api.paginationGoToFirstPage();
  }, [query, filter]);

  const syncPaging = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    setPaging({ index: api.paginationGetCurrentPage(), total: api.paginationGetRowCount() });
  }, []);

  const onColumnMoved = useCallback((e: ColumnMovedEvent<GridRow>) => {
    if (!e.finished || !e.source.startsWith("ui")) return;
    const order = e.api
      .getColumnState()
      .map((c) => c.colId)
      .filter((id) => id !== ACTIONS_COLUMN_ID);
    const l = latest.current.layout;
    latest.current.onLayoutChange({ order, widths: l.widths, hidden: l.hidden });
  }, []);

  const onColumnResized = useCallback((e: ColumnResizedEvent<GridRow>) => {
    if (!e.finished || !e.source.startsWith("ui") || !e.columns?.length) return;
    const l = latest.current.layout;
    const widths = { ...l.widths };
    for (const c of e.columns) {
      if (c.getColId() !== ACTIONS_COLUMN_ID) widths[c.getColId()] = c.getActualWidth();
    }
    latest.current.onLayoutChange({ order: l.order, widths, hidden: l.hidden });
  }, []);

  const onCellClicked = useCallback(
    (e: CellClickedEvent<GridRow>) => {
      const colId = e.column.getColId();
      if (e.data && OPENS_AGENT.has(colId)) onOpenAgent(e.data.id);
    },
    [onOpenAgent]
  );

  const onCellKeyDown = useCallback(
    (e: CellKeyDownEvent<GridRow>) => {
      const key = (e.event as KeyboardEvent | null)?.key;
      if (key === "Enter" && e.data && OPENS_AGENT.has(e.column.getColId())) onOpenAgent(e.data.id);
    },
    [onOpenAgent]
  );

  const getRowClass = useCallback(
    (p: RowClassParams<GridRow>) => (p.data?.status === "inactive" ? styles.inactive : undefined),
    []
  );

  const summary = pageSummary(paging.index, AGENTS_PAGE_SIZE, paging.total);

  return (
    <div className={styles.wrap}>
      <div className={styles.grid}>
        <AgGridReact<GridRow>
          theme={kaydGridTheme}
          rowData={rows}
          columnDefs={columnDefs}
          defaultColDef={defaultColDef}
          context={context}
          getRowId={(p) => p.data.id}
          domLayout="autoHeight"
          pagination
          paginationPageSize={AGENTS_PAGE_SIZE}
          paginationPageSizeSelector={false}
          suppressPaginationPanel
          suppressDragLeaveHidesColumns
          stopEditingWhenCellsLoseFocus
          enterNavigatesVerticallyAfterEdit={false}
          isExternalFilterPresent={isExternalFilterPresent}
          doesExternalFilterPass={doesExternalFilterPass}
          getRowClass={getRowClass}
          noRowsOverlayComponent={NoRows}
          onGridReady={(e) => {
            apiRef.current = e.api;
            syncPaging();
          }}
          onFirstDataRendered={() => onReady?.()}
          onPaginationChanged={syncPaging}
          onColumnMoved={onColumnMoved}
          onColumnResized={onColumnResized}
          onCellClicked={onCellClicked}
          onCellKeyDown={onCellKeyDown}
          ensureDomOrder
        />
      </div>
      {summary.pageCount > 1 && (
        <nav className={styles.pagination} aria-label="Agents pages">
          <span className={styles.rangeInfo}>
            Showing {summary.from}–{summary.to} of {summary.total} agents
          </span>
          <div className={styles.pageControls}>
            <Button
              size="sm"
              variant="outline"
              disabled={summary.page <= 1}
              onClick={() => apiRef.current?.paginationGoToPreviousPage()}
            >
              Previous
            </Button>
            <span className={styles.pageInfo} aria-live="polite">
              Page {summary.page} of {summary.pageCount}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={summary.page >= summary.pageCount}
              onClick={() => apiRef.current?.paginationGoToNextPage()}
            >
              Next
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}

