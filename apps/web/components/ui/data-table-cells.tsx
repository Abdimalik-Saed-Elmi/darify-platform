"use client";

import Link from "@/lib/portal-link";
import type { ColumnDef } from "@tanstack/react-table";
import type * as React from "react";

import { Checkbox } from "@/components/ui/checkbox";
import {
  formatCompactUpdatedAt,
  formatUpdatedAtTitle,
} from "@/lib/format-compact-updated-at";
import { cn } from "@/lib/utils";

/** Keep status / money / utility columns from absorbing leftover table width. */
export const shrinkColMeta = {
  headClassName: "w-[1%] whitespace-nowrap",
  cellClassName: "w-[1%] whitespace-nowrap",
} as const;

/** Primary identity column: leftover table width fills here (name can use it). */
export const fillColMeta = {
  headClassName: "min-w-[12rem] w-full max-w-none",
  cellClassName: "min-w-[12rem] w-full max-w-none",
} as const;

/** Shrink column with right-aligned numeric content (rent, amounts). */
export const numericColMeta = {
  headClassName: "w-[1%] whitespace-nowrap text-right",
  cellClassName: "w-[1%] whitespace-nowrap text-right",
} as const;

/**
 * Opt-in `tableClassName` for wide money tables (never applied by DataTable
 * itself): cells use 8px side padding instead of 12px, and truncated text
 * wraps instead of cutting at an ellipsis so the table can use the width it
 * has. Compact timestamp cells (`tabular-nums`) keep their single line.
 */
export const COMPACT_TABLE_CLASS =
  "[&_th]:px-2 [&_td]:px-2 [&_td_.truncate:not(.tabular-nums)]:whitespace-normal [&_td_.truncate:not(.tabular-nums)]:break-words";

/**
 * Opt-in `tableClassName`: pins the last column (Actions) to the right edge of
 * the scroll container so it stays reachable when the table still scrolls.
 *
 * The pinned cell must be opaque (scrolled cells slide under it) yet show the
 * row's own background, which is translucent and varies (zebra, hover, selected,
 * `getRowClassName`). So the cell inherits the row's colour (`bg-inherit`) and two
 * pseudo-elements stack inside the cell's own stacking context (sticky makes one):
 * `::before` an opaque `--card` underlay, `::after` the inherited row colour on top
 * of it. Result: the row's colour over solid card, whatever the row's colour is.
 */
export const STICKY_LAST_COLUMN_CLASS =
  "[&_th:last-child]:sticky [&_th:last-child]:right-0 [&_th:last-child]:z-10 [&_th:last-child]:bg-slate-50 [&_td:last-child]:sticky [&_td:last-child]:right-0 [&_td:last-child]:bg-inherit [&_td:last-child]:shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.14)] [&_td:last-child]:before:absolute [&_td:last-child]:before:inset-0 [&_td:last-child]:before:-z-10 [&_td:last-child]:before:bg-card [&_td:last-child]:before:content-[''] [&_td:last-child]:after:absolute [&_td:last-child]:after:inset-0 [&_td:last-child]:after:-z-10 [&_td:last-child]:after:bg-inherit [&_td:last-child]:after:content-['']";

/** Stop row-level navigation when interacting with controls inside a cell. */
export function stopRowClick(e: React.SyntheticEvent) {
  e.stopPropagation();
}

export function NaCell({ value }: { value?: string | null }) {
  if (!value || value === "—") {
    return <span className="text-sm text-slate-400">N/A</span>;
  }
  return <>{value}</>;
}

/** Primary line + optional muted secondary / tertiary lines. */
export function StackedCell({
  primary,
  secondary,
  tertiary,
  className,
}: {
  primary: React.ReactNode;
  secondary?: React.ReactNode;
  tertiary?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 w-full", className)}>
      <div className="truncate text-sm font-semibold leading-tight text-slate-900">
        {primary || <span className="font-normal text-slate-400">—</span>}
      </div>
      {secondary != null && secondary !== "" && (
        <div className="mt-0.5 truncate text-xs leading-tight text-slate-500">
          {secondary}
        </div>
      )}
      {tertiary != null && tertiary !== "" && (
        <div className="mt-0.5 truncate text-xs leading-tight text-slate-400">
          {tertiary}
        </div>
      )}
    </div>
  );
}

/** Tenant / property / unit style context block. */
export function EntityContextCell({
  title,
  subtitle,
  meta,
  icon: Icon,
  className,
}: {
  title?: string | null;
  subtitle?: string | null;
  meta?: string | null;
  icon?: React.ElementType;
  className?: string;
}) {
  if (!title && !subtitle) {
    return <NaCell />;
  }
  return (
    <div className={cn("flex min-w-0 w-full items-start gap-1.5", className)}>
      {Icon ? (
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
      ) : null}
      <StackedCell
        primary={title || "—"}
        secondary={subtitle}
        tertiary={meta}
        className="max-w-none"
      />
    </div>
  );
}

/** Total on top, balance (or secondary amount) muted below. */
export function MoneyPairCell({
  primary,
  secondary,
  secondaryPrefix = "Bal",
  className,
}: {
  primary: string;
  secondary?: string | null;
  secondaryPrefix?: string;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-sm font-semibold tabular-nums text-slate-900">
        {primary}
      </div>
      {secondary != null && secondary !== "" && (
        <div className="mt-0.5 text-xs tabular-nums text-slate-500">
          {secondaryPrefix ? `${secondaryPrefix} ` : null}
          {secondary}
        </div>
      )}
    </div>
  );
}

const RANGE_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatRangeDate(value: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (iso) {
    return `${iso[3]} ${RANGE_MONTHS[Number(iso[2]) - 1]} ${iso[1]}`;
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function compactDurationLabel(duration: string): string {
  const t = duration.trim();
  const years = /^(\d+)\s+Years?$/i.exec(t);
  if (years) return Number(years[1]) === 1 ? "1 year" : `${years[1]} years`;
  const months = /^(\d+)\s+Months?$/i.exec(t);
  if (months) return Number(months[1]) === 1 ? "1 mo" : `${months[1]} mo`;
  if (/^less than 1 month$/i.test(t)) return "< 1 mo";
  return t;
}

/** Compact start→end range with an optional muted duration pill. */
export function DateRangeCell({
  start,
  end,
  duration,
  openEndedLabel = "Open-ended",
  className,
}: {
  start: string;
  end?: string | null;
  duration?: string | null;
  openEndedLabel?: string;
  className?: string;
}) {
  const startLabel = formatRangeDate(start);
  const endLabel = end ? formatRangeDate(end) : openEndedLabel;
  const showDuration =
    Boolean(duration) && duration !== openEndedLabel && duration !== "—";
  return (
    <div
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 whitespace-nowrap",
        className,
      )}
    >
      <span className="text-sm tabular-nums leading-none text-slate-800">
        {startLabel}
        <span className="mx-1 text-slate-400">→</span>
        {endLabel}
      </span>
      {showDuration && duration ? (
        <span className="inline-flex items-center rounded-full bg-slate-100 px-1.5 py-px text-[10px] font-medium leading-4 text-slate-500 ring-1 ring-inset ring-slate-200/90">
          {compactDurationLabel(duration)}
        </span>
      ) : null}
    </div>
  );
}

export function ActionIconGroup({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="inline-flex items-stretch divide-x divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white"
      data-no-row-click
    >
      {children}
    </div>
  );
}

export function ActionIconBtn({
  href,
  label,
  icon: Icon,
  className,
  onClick,
  variant = "solid",
}: {
  href?: string;
  label: string;
  icon: React.ElementType;
  className?: string;
  onClick?: () => void;
  variant?: "solid" | "ghost";
}) {
  const cls = cn(
    "inline-flex h-7 w-7 items-center justify-center transition-colors",
    variant === "solid" &&
      "rounded-md text-white shadow-sm hover:brightness-110 hover:shadow-md active:scale-95",
    variant === "ghost" &&
      "rounded-none bg-transparent text-slate-500 shadow-none hover:bg-slate-50 hover:text-slate-900 hover:shadow-none hover:brightness-100 active:bg-slate-100",
    className,
  );
  if (href) {
    return (
      <Link
        href={href}
        title={label}
        aria-label={label}
        className={cls}
        onClick={stopRowClick}
      >
        <Icon className="h-3.5 w-3.5" strokeWidth={2.25} />
      </Link>
    );
  }
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cls}
      onClick={(e) => {
        stopRowClick(e);
        onClick?.();
      }}
    >
      <Icon className="h-3.5 w-3.5" strokeWidth={2.25} />
    </button>
  );
}

export function StatusPill({
  label,
  tone,
}: {
  label: string;
  tone: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-w-[4.25rem] justify-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
        tone,
      )}
    >
      {label}
    </span>
  );
}

export function dataTableSelectColumn<T>(): ColumnDef<T> {
  return {
    id: "select",
    header: ({ table }) => (
      <div data-no-row-click onClick={stopRowClick} onKeyDown={stopRowClick}>
        <Checkbox
          checked={
            table.getIsAllPageRowsSelected() ||
            (table.getIsSomePageRowsSelected() && "indeterminate")
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label="Select all"
          className="translate-y-[2px]"
        />
      </div>
    ),
    cell: ({ row }) => (
      <div data-no-row-click onClick={stopRowClick} onKeyDown={stopRowClick}>
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label="Select row"
          className="translate-y-[2px]"
        />
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
    meta: {
      disableRowClick: true,
      headClassName: "w-[1%] px-2.5",
      cellClassName: "w-[1%] px-2.5",
    },
  };
}

export function dataTableIndexColumn<T>(): ColumnDef<T> {
  return {
    id: "index",
    header: "#",
    cell: ({ row, table }) => {
      const meta = table.options.meta as
        | { externalPagination?: { pageIndex: number; pageSize: number } }
        | undefined;
      const external = meta?.externalPagination;
      // TanStack `row.index` is the index in the full (filtered/sorted) row
      // model — already absolute across client-side pages. Only add an offset
      // when the parent owns paging and passes a page slice of data.
      const displayIndex = external
        ? external.pageIndex * external.pageSize + row.index + 1
        : row.index + 1;
      return (
        <span className="text-xs font-medium tabular-nums text-slate-500">
          {displayIndex}
        </span>
      );
    },
    enableSorting: false,
    enableHiding: false,
    meta: {
      headClassName: "w-[1%] px-2.5",
      cellClassName: "w-[1%] px-2.5",
    },
  };
}

function timestampMs(value: unknown): number {
  if (value == null || value === "") return Number.NEGATIVE_INFINITY;
  const t = value instanceof Date ? value.getTime() : new Date(String(value)).getTime();
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

/** Narrow muted, sortable "Updated" column; place immediately before Actions. */
export function dataTableUpdatedAtColumn<
  T extends { updatedAt?: string | Date | null },
>(): ColumnDef<T> {
  return dataTableTimestampColumn<T>("updatedAt", "Updated");
}

/** Narrow muted, sortable "Created" column; place before Updated / Actions. */
export function dataTableCreatedAtColumn<
  T extends { createdAt?: string | Date | null },
>(): ColumnDef<T> {
  return dataTableTimestampColumn<T>("createdAt", "Created");
}

/** Shared body of the Created / Updated columns (compact, full time on hover). */
export function dataTableTimestampColumn<T>(
  field: "createdAt" | "updatedAt",
  header: string,
): ColumnDef<T> {
  return {
    id: field,
    accessorFn: (row) =>
      (row as Record<string, unknown>)[field] as string | Date | null | undefined,
    header,
    sortingFn: (a, b, columnId) =>
      timestampMs(a.getValue(columnId)) - timestampMs(b.getValue(columnId)),
    cell: ({ row }) => {
      const value = (row.original as Record<string, unknown>)[field] as
        | string
        | Date
        | null
        | undefined;
      return (
        <span
          className="block max-w-[7.5rem] truncate text-right text-xs tabular-nums text-slate-400"
          title={formatUpdatedAtTitle(value)}
        >
          {formatCompactUpdatedAt(value)}
        </span>
      );
    },
    enableSorting: true,
    meta: {
      headClassName:
        "w-[1%] max-w-[7.5rem] whitespace-nowrap px-2 text-right",
      cellClassName:
        "w-[1%] max-w-[7.5rem] whitespace-nowrap px-2 text-right",
    },
  };
}

export function dataTableActionsColumn<T>(
  renderActions: (row: T) => React.ReactNode,
): ColumnDef<T> {
  return {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => (
      <div data-no-row-click onClick={stopRowClick} onKeyDown={stopRowClick}>
        {renderActions(row.original)}
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
    meta: {
      disableRowClick: true,
      headClassName: "w-[1%] whitespace-nowrap px-2 text-right",
      cellClassName: "w-[1%] whitespace-nowrap px-2 text-right",
    },
  };
}

export const ACTIVE_STATUS_TONE =
  "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15";
export const INACTIVE_STATUS_TONE =
  "bg-slate-100 text-slate-600 ring-1 ring-slate-300/40";
