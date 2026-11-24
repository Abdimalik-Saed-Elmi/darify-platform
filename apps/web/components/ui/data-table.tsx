"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
} from "lucide-react"
import {
  ColumnDef,
  ColumnFiltersState,
  OnChangeFn,
  Row,
  RowSelectionState,
  SortingState,
  VisibilityState,
  flexRender,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table"

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Button } from "@/components/ui/button"

import { DataTablePagination } from "./data-table-pagination"
import { DataTableToolbar } from "./data-table-toolbar"
import { dataTableTimestampColumn } from "./data-table-cells"
import {
  DataTableDateFilter,
  EMPTY_DATE_FILTER,
  applyDateFilter,
  availableDateFields,
  type DateFilterField,
  type DateFilterValue,
} from "./data-table-date-filter"
import { cn } from "@/lib/utils"

const ROW_CLICK_IGNORE =
  'a, button, input, textarea, select, label, [role="checkbox"], [role="menuitem"], [role="button"], [data-no-row-click]'

type ColumnMeta = {
  headClassName?: string
  cellClassName?: string
  searchOnly?: boolean
  disableRowClick?: boolean
}

/** When the parent owns paging (server or pre-sliced), pass this for continuous # indexes. */
export type DataTableExternalPagination = {
  /** 0-based page index owned by the parent */
  pageIndex: number
  pageSize: number
}

export type DataTableMeta = {
  externalPagination?: DataTableExternalPagination
  [key: string]: unknown
}

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[]
  data: TData[]
  filterColumn?: string
  searchColumn?: string
  searchPlaceholder?: string
  filterOptions?: Record<string, { label: string, value: string }[]>
  meta?: DataTableMeta
  variant?: "default" | "clean"
  filterTitle?: string
  tableClassName?: string
  columnFilters?: ColumnFiltersState
  onColumnFiltersChange?: OnChangeFn<ColumnFiltersState>
  rowSelection?: RowSelectionState
  onRowSelectionChange?: OnChangeFn<RowSelectionState>
  getRowId?: (row: TData) => string
  enableRowSelection?: boolean | ((row: Row<TData>) => boolean)
  /** When set, clicking a row navigates to this href (interactive controls are ignored). */
  getRowHref?: (row: TData) => string | null | undefined
  /** Hide built-in pager (use when the parent owns server pagination). */
  hidePagination?: boolean
  /** Hide search/filter toolbar (use when filters are server-side). */
  hideToolbar?: boolean
  /**
   * Adds a "Created / Updated" date-range filter (Today, Last 7 days, This
   * month, Last month, custom) applied client-side to `data`, plus sortable
   * Created / Updated columns when the columns don't already have them. Only
   * shown when the rows carry `createdAt` / `updatedAt`. Renders even when
   * `hideToolbar` is set.
   */
  dateFilter?: boolean
  /**
   * The owner's ruling of 15 November 2026, 11:10, section 5: cut Created and Updated **on the
   * five money tables only**, "not on the registers — a tenant or unit record genuinely wants to
   * know when it was last touched". Pass false to drop the two COLUMNS while keeping the date
   * range FILTER, which is a different thing and was not ruled on.
   */
  dateColumns?: boolean
  /**
   * When this value changes (e.g. parent debounced search), reset to page 1.
   * Use for custom search that filters `data` outside the table toolbar.
   */
  paginationResetKey?: string | number
  emptyMessage?: string
  /** Extra classes for each body row (e.g. status accent). */
  getRowClassName?: (row: TData) => string | undefined
  /**
   * When parent owns paging (page-sliced data), set this so `#` indexes
   * continue across pages: pageIndex * pageSize + row.index + 1.
   * Do not pass this for client-side DataTable pagination — row.index is
   * already absolute in that case.
   */
  externalPagination?: DataTableExternalPagination
}

function SortablePlainHeader({
  title,
  sorted,
  onToggle,
  className,
}: {
  title: React.ReactNode
  sorted: false | "asc" | "desc"
  onToggle: () => void
  className?: string
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn(
        "-ml-3 h-8 gap-1.5 px-2 font-medium hover:bg-slate-100/80 data-[state=sorted]:text-slate-900",
        className,
      )}
      data-state={sorted ? "sorted" : undefined}
      onClick={onToggle}
    >
      <span>{title}</span>
      {sorted === "desc" ? (
        <ArrowDown className="size-3.5 text-slate-700" />
      ) : sorted === "asc" ? (
        <ArrowUp className="size-3.5 text-slate-700" />
      ) : (
        <ChevronsUpDown className="size-3.5 text-slate-400" />
      )}
    </Button>
  )
}

export function DataTable<TData, TValue>({
  columns: columnsProp,
  data: dataProp,
  filterColumn,
  searchColumn,
  searchPlaceholder,
  filterOptions,
  meta,
  variant = "default",
  filterTitle,
  tableClassName,
  columnFilters: controlledColumnFilters,
  onColumnFiltersChange: controlledOnColumnFiltersChange,
  rowSelection: controlledRowSelection,
  onRowSelectionChange: controlledOnRowSelectionChange,
  getRowId,
  enableRowSelection = true,
  getRowHref,
  hidePagination = false,
  hideToolbar = false,
  paginationResetKey,
  emptyMessage = "No results.",
  getRowClassName,
  externalPagination,
  dateFilter = false,
  dateColumns = true,
}: DataTableProps<TData, TValue>) {
  const router = useRouter()

  // Optional Created / Updated date-range filter (client-side).
  const [dateFilterState, setDateFilterState] =
    React.useState<DateFilterValue>(EMPTY_DATE_FILTER)
  const dateFields = React.useMemo<DateFilterField[]>(
    () => (dateFilter ? availableDateFields(dataProp) : []),
    [dateFilter, dataProp],
  )
  const dateFilterValue = React.useMemo<DateFilterValue>(
    () =>
      dateFields.length && !dateFields.includes(dateFilterState.field)
        ? { ...dateFilterState, field: dateFields[0] }
        : dateFilterState,
    [dateFields, dateFilterState],
  )
  const data = React.useMemo(
    () => (dateFields.length ? applyDateFilter(dataProp, dateFilterValue) : dataProp),
    [dataProp, dateFields.length, dateFilterValue],
  )
  const columns = React.useMemo(() => {
    if (!dateFields.length || !dateColumns) return columnsProp
    const idOf = (c: ColumnDef<TData, TValue>) =>
      c.id ?? ("accessorKey" in c ? String(c.accessorKey) : undefined)
    const next = [...columnsProp]
    for (const field of dateFields) {
      if (next.some((c) => idOf(c) === field)) continue
      const before =
        field === "createdAt"
          ? next.findIndex((c) => idOf(c) === "updatedAt" || idOf(c) === "actions")
          : next.findIndex((c) => idOf(c) === "actions")
      const col = dataTableTimestampColumn<TData>(
        field,
        field === "createdAt" ? "Created" : "Updated",
      ) as ColumnDef<TData, TValue>
      if (before === -1) next.push(col)
      else next.splice(before, 0, col)
    }
    return next
  }, [columnsProp, dateFields, dateColumns])
  const dateFilterNode = dateFields.length ? (
    <DataTableDateFilter
      value={dateFilterValue}
      onChange={setDateFilterState}
      fields={dateFields}
    />
  ) : null
  const dateFilterKey = JSON.stringify(dateFilterValue)

  const [internalRowSelection, setInternalRowSelection] = React.useState<RowSelectionState>({})
  const rowSelection = controlledRowSelection ?? internalRowSelection
  const onRowSelectionChange = controlledOnRowSelectionChange ?? setInternalRowSelection
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>(() => {
    const hidden: VisibilityState = {}
    for (const column of columns) {
      if ((column.meta as ColumnMeta | undefined)?.searchOnly) {
        const id = column.id ?? ("accessorKey" in column ? String(column.accessorKey) : undefined)
        if (id) hidden[id] = false
      }
    }
    return hidden
  })
  const [internalColumnFilters, setInternalColumnFilters] = React.useState<ColumnFiltersState>([])
  const columnFilters = controlledColumnFilters ?? internalColumnFilters
  const onColumnFiltersChange = controlledOnColumnFiltersChange ?? setInternalColumnFilters
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [pagination, setPagination] = React.useState({
    pageIndex: 0,
    pageSize: hidePagination ? Math.max(data.length, 50) : 20,
  })

  // Parent owns paging: show every row in the current page slice.
  React.useLayoutEffect(() => {
    if (!hidePagination) return
    const nextSize = Math.max(data.length, 1)
    setPagination((prev) =>
      prev.pageSize === nextSize && prev.pageIndex === 0
        ? prev
        : { pageIndex: 0, pageSize: nextSize },
    )
  }, [hidePagination, data.length])

  // Client paging: filter/sort the full `data` first, then paginate.
  // Reset to page 1 when toolbar filters or parent search key change so
  // matches aren't hidden behind an empty high page index.
  const columnFilterKey = JSON.stringify(columnFilters)
  React.useLayoutEffect(() => {
    if (hidePagination) return
    setPagination((prev) =>
      prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 },
    )
  }, [columnFilterKey, paginationResetKey, dateFilterKey, hidePagination])

  // Parent re-filtered the dataset (custom search): clamp/reset if the
  // current page is past the filtered result set.
  React.useLayoutEffect(() => {
    if (hidePagination) return
    setPagination((prev) => {
      const maxIndex = Math.max(
        0,
        Math.ceil(Math.max(data.length, 1) / prev.pageSize) - 1,
      )
      if (prev.pageIndex <= maxIndex) return prev
      return { ...prev, pageIndex: 0 }
    })
  }, [data.length, hidePagination])

  const navigateRow = React.useCallback(
    (href: string) => {
      router.push(href)
    },
    [router],
  )

  const tableMeta = React.useMemo<DataTableMeta>(
    () => ({
      ...meta,
      externalPagination: externalPagination ?? meta?.externalPagination,
    }),
    [meta, externalPagination],
  )

  const table = useReactTable({
    data,
    columns,
    meta: tableMeta,
    getRowId,
    state: {
      sorting,
      columnVisibility,
      rowSelection,
      columnFilters,
      pagination,
    },
    onPaginationChange: setPagination,
    autoResetPageIndex: true,
    enableRowSelection,
    enableFilters: true,
    enableColumnFilters: true,
    filterFns: {
      booleanFilter: (row, columnId, filterValue) => {
        if (!filterValue || !filterValue.length) return true;
        const rowValue = Boolean(row.getValue(columnId));
        const filterBool = Boolean(filterValue[0]);
        return rowValue === filterBool;
      }
    },
    onRowSelectionChange,
    onSortingChange: setSorting,
    onColumnFiltersChange,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
  })

  const isClean = variant === "clean"

  return (
    <div className={cn(!isClean && "space-y-4")}>
      <div
        className={cn(
          "print:hidden",
          isClean && "border-b border-slate-200 px-3 py-2",
          hideToolbar && "hidden",
        )}
      >
        <DataTableToolbar
          table={table}
          filterColumn={filterColumn}
          searchColumn={searchColumn}
          searchPlaceholder={searchPlaceholder}
          filterOptions={filterOptions}
          filterTitle={filterTitle}
          extraFilters={dateFilterNode}
        />
      </div>
      {hideToolbar && dateFilterNode && (
        <div
          className={cn(
            "flex items-center justify-end gap-2 print:hidden",
            isClean ? "border-b border-slate-200 px-3 py-2" : "",
          )}
        >
          {dateFilterNode}
        </div>
      )}
      <div
        className={cn(
          "overflow-x-auto",
          !isClean && "rounded-md border",
          isClean && "scrollbar-thin",
        )}
      >
        <Table className={cn("w-full min-w-[36rem]", tableClassName)}>
          <TableHeader
            className={cn(
              isClean && "bg-slate-50/80 [&_tr]:border-slate-200",
            )}
          >
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow
                key={headerGroup.id}
                className={cn(
                  isClean &&
                    "!border-slate-200 hover:!bg-transparent even:!bg-transparent",
                )}
              >
                {headerGroup.headers.map((header) => {
                  const meta = header.column.columnDef.meta as ColumnMeta | undefined
                  const headerDef = header.column.columnDef.header
                  const isPlainHeader = typeof headerDef === "string"
                  const canSort = header.column.getCanSort()
                  return (
                    <TableHead
                      key={header.id}
                      colSpan={header.colSpan}
                      className={cn(
                        "whitespace-nowrap",
                        isClean &&
                          "h-8 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500",
                        meta?.headClassName,
                      )}
                    >
                      {header.isPlaceholder ? null : isPlainHeader && canSort ? (
                        <SortablePlainHeader
                          title={headerDef}
                          sorted={header.column.getIsSorted()}
                          onToggle={() =>
                            header.column.toggleSorting(
                              header.column.getIsSorted() === "asc",
                            )
                          }
                          className={
                            isClean
                              ? "h-7 -ml-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500"
                              : undefined
                          }
                        />
                      ) : (
                        flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map((row) => {
                const href = getRowHref?.(row.original) || undefined
                const navigable = Boolean(href)
                return (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                  tabIndex={navigable ? 0 : undefined}
                  role={navigable ? "link" : undefined}
                  onClick={(e) => {
                    if (!href) return
                    const target = e.target as HTMLElement
                    if (target.closest(ROW_CLICK_IGNORE)) return
                    navigateRow(href)
                  }}
                  onKeyDown={(e) => {
                    if (!href) return
                    if (e.key !== "Enter" && e.key !== " ") return
                    const target = e.target as HTMLElement
                    if (target !== e.currentTarget && target.closest(ROW_CLICK_IGNORE)) {
                      return
                    }
                    e.preventDefault()
                    navigateRow(href)
                  }}
                  className={cn(
                    "hover:!bg-slate-50/90 data-[state=selected]:!bg-teal-50/50",
                    isClean &&
                      "!border-slate-100 even:!bg-slate-50/45 hover:!bg-slate-100/70",
                    getRowClassName?.(row.original),
                    navigable && "cursor-pointer",
                  )}
                >
                  {row.getVisibleCells().map((cell) => {
                    const meta = cell.column.columnDef.meta as ColumnMeta | undefined
                    return (
                    <TableCell
                      key={cell.id}
                      className={cn(
                        isClean && "px-3 py-1.5 text-slate-700",
                        meta?.cellClassName,
                      )}
                      onClick={
                        meta?.disableRowClick
                          ? (e) => e.stopPropagation()
                          : undefined
                      }
                    >
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </TableCell>
                    )
                  })}
                </TableRow>
                )
              })
            ) : (
              <TableRow className={cn(isClean && "hover:!bg-transparent")}>
                <TableCell
                  colSpan={table.getVisibleLeafColumns().length || columns.length}
                  className={cn(
                    "h-24 text-center text-sm text-slate-500",
                    isClean && "text-slate-500",
                  )}
                >
                  {emptyMessage}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {!hidePagination && (
        <div
          className={cn(
            "print:hidden",
            isClean && "border-t border-slate-200 px-3 py-2",
          )}
        >
          <DataTablePagination table={table} />
        </div>
      )}
    </div>
  )
}
