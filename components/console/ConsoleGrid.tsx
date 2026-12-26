"use client";

/**
 * The console's tables, on AG Grid Community. Loaded only through
 * components/console/grids.tsx (next/dynamic, ssr: false), so the rest of the
 * app ships no AG Grid. Read-only: every cell is text, a pill, a link or a button.
 * Rows arrive from server pages already formatted, so the grids hold no dates logic.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AgGridReact } from "ag-grid-react";
import {
  CellStyleModule,
  ClientSideRowModelModule,
  ModuleRegistry,
  PaginationModule,
  ValidationModule,
  type ColDef,
  type GridApi,
  type ICellRendererParams,
} from "ag-grid-community";
import { Button } from "@/components/ui/button";
import { kaydGridTheme } from "@/components/shared/kaydGridTheme";
import { resetToPath } from "@/lib/session-reset";
import { consoleAction } from "./consoleApi";
import { SubscriptionEditor, type SubscriptionValues } from "./SubscriptionEditor";
import type { Tone } from "@/lib/console/attention";
import pills from "@/app/console/console.module.css";
import styles from "./ConsoleGrid.module.css";

ModuleRegistry.registerModules([
  ClientSideRowModelModule,
  PaginationModule,
  CellStyleModule,
  // Warns in development about options that need a module not registered here.
  ...(process.env.NODE_ENV !== "production" ? [ValidationModule] : []),
]);

const PILL: Record<Tone, string> = {
  ok: pills.pillOk,
  warn: pills.pillWarn,
  bad: pills.pillBad,
  info: pills.pillInfo,
};

const TONE: Record<Tone, string> = {
  ok: styles.ok,
  warn: styles.warn,
  bad: styles.bad,
  info: styles.info,
};

const DEFAULT_COL: ColDef = {
  sortable: true,
  resizable: false,
  suppressMovable: true,
  minWidth: 80,
};

/** Columns with no value of their own (buttons). */
const ACTION_COL = { sortable: false, headerName: "" };

// ── The grid itself ────────────────────────────────────────────────────────

function BaseGrid<T extends { id: string | number }>({
  rows,
  columns,
  label,
  noun,
  empty,
  pageSize = 25,
  rowHeight = 48,
}: {
  rows: T[];
  columns: ColDef<T>[];
  /** Accessible name, e.g. "Organisations". */
  label: string;
  /** Plural noun for the footer, e.g. "organisations". */
  noun: string;
  empty: string;
  pageSize?: number;
  rowHeight?: number;
}) {
  const apiRef = useRef<GridApi<T> | null>(null);
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const sync = useCallback(() => {
    if (apiRef.current) setPage(apiRef.current.paginationGetCurrentPage());
  }, []);

  if (rows.length === 0) return <p className={styles.empty}>{empty}</p>;

  const from = page * pageSize + 1;
  const to = Math.min(rows.length, (page + 1) * pageSize);

  return (
    <div className={styles.wrap}>
      <div className={styles.grid} role="region" aria-label={label}>
        <AgGridReact<T>
          theme={kaydGridTheme}
          rowData={rows}
          columnDefs={columns}
          defaultColDef={DEFAULT_COL as ColDef<T>}
          getRowId={(p) => String(p.data.id)}
          domLayout="autoHeight"
          rowHeight={rowHeight}
          pagination
          paginationPageSize={pageSize}
          paginationPageSizeSelector={false}
          suppressPaginationPanel
          suppressCellFocus
          enableCellTextSelection
          ensureDomOrder
          onGridReady={(e) => {
            apiRef.current = e.api;
            sync();
          }}
          onPaginationChanged={sync}
        />
      </div>
      {pageCount > 1 && (
        <nav className={styles.pagination} aria-label={`${label} pages`}>
          <span>
            Showing {from}–{to} of {rows.length} {noun}
          </span>
          <div className={styles.pageControls}>
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 0}
              onClick={() => apiRef.current?.paginationGoToPreviousPage()}
            >
              Previous
            </Button>
            <span aria-live="polite">
              Page {page + 1} of {pageCount}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= pageCount - 1}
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

function TwoLine({ href, title, sub }: { href?: string; title: string; sub?: string | null }) {
  return (
    <span className={styles.two}>
      {href ? (
        <Link href={href} className={styles.link} title={title}>
          {title}
        </Link>
      ) : (
        <span title={title}>{title}</span>
      )}
      {sub && (
        <span className={styles.sub} title={sub}>
          {sub}
        </span>
      )}
    </span>
  );
}

function PillCell({ tone, text }: { tone: Tone; text: string }) {
  return <span className={PILL[tone]}>{text}</span>;
}

// ── Organisations ──────────────────────────────────────────────────────────

export type OrgRow = {
  id: string;
  name: string;
  adminName: string | null;
  statusLabel: string;
  statusTone: Tone;
  healthLabel: string;
  healthTone: Tone;
  people: number;
  locations: number;
  /** ISO time, for sorting. */
  lastActivity: string | null;
  lastActivityText: string;
  plan: string | null;
  /** yyyy-mm-dd, for sorting. */
  due: string | null;
  dueText: string | null;
};

function OpenAccountButton({ organisationId, name }: { organisationId: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  async function open() {
    setBusy(true);
    setFailed(null);
    try {
      await consoleAction("open_account", { organisationId });
      resetToPath("/dashboard");
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }
  return (
    <span className={styles.rowActions}>
      <Button
        size="sm"
        variant="outline"
        onClick={open}
        disabled={busy}
        aria-label={`Open account for ${name}`}
        title={failed ?? undefined}
      >
        {busy ? "Opening…" : failed ? "Try again" : "Open account"}
      </Button>
    </span>
  );
}

export function OrgGrid({ rows, canOpen }: { rows: OrgRow[]; canOpen: boolean }) {
  const columns = useMemo<ColDef<OrgRow>[]>(
    () => [
      {
        headerName: "Organisation",
        field: "name",
        flex: 2,
        minWidth: 170,
        cellRenderer: (p: ICellRendererParams<OrgRow>) =>
          p.data && (
            <TwoLine
              href={`/console/organisations/${p.data.id}`}
              title={p.data.name}
              sub={`Admin: ${p.data.adminName ?? "none"}`}
            />
          ),
      },
      {
        headerName: "Status",
        field: "statusLabel",
        width: 112,
        cellRenderer: (p: ICellRendererParams<OrgRow>) =>
          p.data && <PillCell tone={p.data.statusTone} text={p.data.statusLabel} />,
      },
      {
        headerName: "Health",
        field: "healthLabel",
        width: 130,
        cellRenderer: (p: ICellRendererParams<OrgRow>) =>
          p.data && <span className={`${styles.health} ${TONE[p.data.healthTone]}`}>{p.data.healthLabel}</span>,
      },
      { headerName: "People", field: "people", type: "rightAligned", width: 80 },
      {
        headerName: "Last active",
        field: "lastActivity",
        width: 190,
        valueFormatter: (p) => p.data?.lastActivityText ?? "",
      },
      {
        headerName: "Plan",
        field: "due",
        flex: 1.5,
        minWidth: 186,
        cellRenderer: (p: ICellRendererParams<OrgRow>) =>
          p.data &&
          (p.data.plan || p.data.dueText ? (
            <TwoLine title={p.data.plan ?? "No plan set"} sub={p.data.dueText} />
          ) : (
            <span className={styles.muted}>Not set</span>
          )),
      },
      ...(canOpen
        ? [
            {
              ...ACTION_COL,
              colId: "open",
              width: 150,
              minWidth: 150,
              cellRenderer: (p: ICellRendererParams<OrgRow>) =>
                p.data && <OpenAccountButton organisationId={p.data.id} name={p.data.name} />,
            } as ColDef<OrgRow>,
          ]
        : []),
    ],
    [canOpen]
  );
  return (
    <BaseGrid
      rows={rows}
      columns={columns}
      label="Organisations"
      noun="organisations"
      empty="No organisations match."
      rowHeight={60}
    />
  );
}

// ── People ─────────────────────────────────────────────────────────────────

export type PersonRow = {
  id: string;
  name: string;
  email: string;
  roleLabel: string;
  isAdmin: boolean;
  organisationId: string;
  organisationName: string;
  lastActive: string | null;
  lastActiveText: string;
  statusLabel: string;
  statusTone: Tone;
};

export function PeopleGrid({
  rows,
  showOrganisation,
  empty = "No people match.",
}: {
  rows: PersonRow[];
  showOrganisation: boolean;
  empty?: string;
}) {
  const columns = useMemo<ColDef<PersonRow>[]>(
    () => [
      {
        headerName: "Name",
        field: "name",
        flex: 2,
        minWidth: 220,
        cellRenderer: (p: ICellRendererParams<PersonRow>) =>
          p.data && <TwoLine href={`/console/people/${p.data.id}`} title={p.data.name} sub={p.data.email} />,
      },
      ...(showOrganisation
        ? [
            {
              headerName: "Organisation",
              field: "organisationName",
              flex: 1.5,
              minWidth: 180,
              cellRenderer: (p: ICellRendererParams<PersonRow>) =>
                p.data && (
                  <Link href={`/console/organisations/${p.data.organisationId}`} className={styles.link}>
                    {p.data.organisationName}
                  </Link>
                ),
            } as ColDef<PersonRow>,
          ]
        : []),
      {
        headerName: "Role",
        field: "roleLabel",
        flex: 1,
        minWidth: 110,
        cellRenderer: (p: ICellRendererParams<PersonRow>) =>
          p.data && (p.data.isAdmin ? <PillCell tone="info" text="Admin" /> : p.data.roleLabel),
      },
      {
        headerName: "Last active",
        field: "lastActive",
        width: 190,
        valueFormatter: (p) => p.data?.lastActiveText ?? "",
      },
      {
        headerName: "Status",
        field: "statusLabel",
        flex: 1,
        minWidth: 160,
        cellRenderer: (p: ICellRendererParams<PersonRow>) =>
          p.data && <PillCell tone={p.data.statusTone} text={p.data.statusLabel} />,
      },
    ],
    [showOrganisation]
  );
  return <BaseGrid rows={rows} columns={columns} label="People" noun="people" empty={empty} rowHeight={60} />;
}

// ── Activity ───────────────────────────────────────────────────────────────

export type ActivityGridRow = {
  id: number;
  /** ISO time, for sorting. */
  createdAt: string;
  whenText: string;
  organisationName: string;
  actorName: string;
  label: string;
  tone: Tone;
  detail: string;
  /** Formatted amount, "Hidden", or "". */
  amountText: string;
};

export function ActivityGrid({
  rows,
  showOrganisation = true,
  showPerson = true,
  showAmount = true,
  pageSize = 25,
  empty = "Nothing matches these filters.",
}: {
  rows: ActivityGridRow[];
  showOrganisation?: boolean;
  showPerson?: boolean;
  showAmount?: boolean;
  pageSize?: number;
  empty?: string;
}) {
  const columns = useMemo<ColDef<ActivityGridRow>[]>(() => {
    const cols: ColDef<ActivityGridRow>[] = [
      {
        headerName: "When",
        field: "createdAt",
        width: 190,
        valueFormatter: (p) => p.data?.whenText ?? "",
      },
    ];
    if (showOrganisation) {
      cols.push({ headerName: "Organisation", field: "organisationName", flex: 1.6, minWidth: 170 });
    }
    if (showPerson) cols.push({ headerName: "Person", field: "actorName", flex: 1.2, minWidth: 130 });
    cols.push(
      {
        headerName: "What",
        field: "label",
        width: 150,
        cellRenderer: (p: ICellRendererParams<ActivityGridRow>) =>
          p.data && <PillCell tone={p.data.tone} text={p.data.label} />,
      },
      {
        headerName: "Detail",
        field: "detail",
        flex: 3,
        minWidth: 200,
        sortable: false,
        cellRenderer: (p: ICellRendererParams<ActivityGridRow>) =>
          p.data && <span title={p.data.detail}>{p.data.detail}</span>,
      }
    );
    if (showAmount) {
      cols.push({
        headerName: "Amount",
        field: "amountText",
        type: "rightAligned",
        sortable: false,
        width: 100,
        cellRenderer: (p: ICellRendererParams<ActivityGridRow>) =>
          p.data &&
          (p.data.amountText === "Hidden" ? <span className={styles.muted}>Hidden</span> : p.data.amountText),
      });
    }
    return cols;
  }, [showOrganisation, showPerson, showAmount]);
  return (
    <BaseGrid rows={rows} columns={columns} label="Activity" noun="entries" empty={empty} pageSize={pageSize} />
  );
}

// ── Subscriptions ──────────────────────────────────────────────────────────

export type SubscriptionRow = SubscriptionValues & {
  id: string;
  statusLabel: string;
  statusTone: Tone;
  priceText: string | null;
  /** yyyy-mm-dd, for sorting. */
  due: string | null;
  dueText: string | null;
  /** "In 3 days", "25 days overdue", "Today". */
  dueNote: string | null;
  dueTone: Tone;
};

export function SubscriptionGrid({ rows }: { rows: SubscriptionRow[] }) {
  const columns = useMemo<ColDef<SubscriptionRow>[]>(
    () => [
      {
        headerName: "Organisation",
        field: "name",
        flex: 2,
        minWidth: 200,
        cellRenderer: (p: ICellRendererParams<SubscriptionRow>) =>
          p.data && (
            <Link href={`/console/organisations/${p.data.id}`} className={styles.link}>
              {p.data.name}
            </Link>
          ),
      },
      {
        headerName: "Status",
        field: "statusLabel",
        flex: 1,
        minWidth: 120,
        cellRenderer: (p: ICellRendererParams<SubscriptionRow>) =>
          p.data && <PillCell tone={p.data.statusTone} text={p.data.statusLabel} />,
      },
      {
        headerName: "Plan",
        field: "plan",
        flex: 1,
        minWidth: 110,
        cellRenderer: (p: ICellRendererParams<SubscriptionRow>) =>
          p.data && (p.data.plan ?? <span className={styles.muted}>Not set</span>),
      },
      {
        headerName: "Per month",
        field: "priceGbpMonthly",
        type: "rightAligned",
        flex: 1,
        minWidth: 110,
        cellRenderer: (p: ICellRendererParams<SubscriptionRow>) =>
          p.data && (p.data.priceText ?? <span className={styles.muted}>Not set</span>),
      },
      {
        headerName: "Next date",
        field: "due",
        flex: 1.6,
        minWidth: 190,
        cellRenderer: (p: ICellRendererParams<SubscriptionRow>) =>
          p.data &&
          (p.data.dueText ? (
            <span className={styles.two}>
              <span>{p.data.dueText}</span>
              {p.data.dueNote && <span className={`${styles.sub} ${TONE[p.data.dueTone]}`}>{p.data.dueNote}</span>}
            </span>
          ) : (
            <span className={styles.muted}>Not set</span>
          )),
      },
      {
        ...ACTION_COL,
        colId: "edit",
        width: 110,
        minWidth: 110,
        cellRenderer: (p: ICellRendererParams<SubscriptionRow>) =>
          p.data && (
            <span className={styles.rowActions}>
              <SubscriptionEditor value={p.data} />
            </span>
          ),
      },
    ],
    []
  );
  return (
    <BaseGrid
      rows={rows}
      columns={columns}
      label="Subscriptions"
      noun="organisations"
      empty="No organisations yet."
      rowHeight={60}
    />
  );
}
