"use client"

import * as React from "react"
import { Table } from "@tanstack/react-table"

import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"

/** Build a compact page list with ellipsis gaps, e.g. [1, "ellipsis", 4, 5, 6, "ellipsis", 20]. */
export function getPaginationItems(
  currentPage: number,
  totalPages: number,
  siblingCount = 1,
): Array<number | "ellipsis"> {
  if (totalPages <= 0) return []
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1)
  }

  const current = Math.min(Math.max(currentPage, 1), totalPages)
  const items: Array<number | "ellipsis"> = []
  const left = Math.max(2, current - siblingCount)
  const right = Math.min(totalPages - 1, current + siblingCount)

  items.push(1)
  if (left > 2) items.push("ellipsis")
  for (let page = left; page <= right; page += 1) items.push(page)
  if (right < totalPages - 1) items.push("ellipsis")
  items.push(totalPages)

  return items
}

export type DataTablePaginationControlsProps = {
  /** 0-based page index */
  pageIndex: number
  pageSize: number
  /** Total pages when known. Omit for prev/next-only (cursor-style) paging. */
  pageCount?: number
  canPreviousPage?: boolean
  canNextPage?: boolean
  onPageChange: (pageIndex: number) => void
  onPageSizeChange?: (pageSize: number) => void
  pageSizeOptions?: number[]
  /** Total filtered rows (for "Showing X–Y of Z"). */
  totalRows?: number
  selectedRows?: number
  showSelected?: boolean
  showPageSize?: boolean
  className?: string
  /** Optional left-side label override. */
  label?: React.ReactNode
}

export function DataTablePaginationControls({
  pageIndex,
  pageSize,
  pageCount,
  canPreviousPage,
  canNextPage,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 30, 40, 50],
  totalRows,
  selectedRows = 0,
  showSelected = false,
  showPageSize = true,
  className,
  label,
}: DataTablePaginationControlsProps) {
  const currentPage = pageIndex + 1
  const knownCount = typeof pageCount === "number" && pageCount > 0
  const safePageCount = knownCount ? Math.max(pageCount, 1) : undefined
  const prevEnabled =
    canPreviousPage ?? pageIndex > 0
  const nextEnabled =
    canNextPage ??
    (safePageCount != null ? pageIndex < safePageCount - 1 : false)

  const from =
    totalRows != null && totalRows > 0
      ? pageIndex * pageSize + 1
      : 0
  const to =
    totalRows != null
      ? Math.min((pageIndex + 1) * pageSize, totalRows)
      : 0

  const rangeLabel =
    label ??
    (totalRows != null ? (
      <>
        {totalRows === 0
          ? "No rows"
          : `Showing ${from}–${to} of ${totalRows}`}
        {showSelected && selectedRows > 0
          ? ` · ${selectedRows} selected`
          : null}
      </>
    ) : safePageCount != null ? (
      <>
        Page {currentPage} of {safePageCount}
        {showSelected && selectedRows > 0
          ? ` · ${selectedRows} selected`
          : null}
      </>
    ) : (
      <>
        Page {currentPage}
        {showSelected && selectedRows > 0
          ? ` · ${selectedRows} selected`
          : null}
      </>
    ))

  const items =
    safePageCount != null
      ? getPaginationItems(currentPage, safePageCount)
      : []

  return (
    <div
      className={cn(
        "flex flex-col gap-3 px-1 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="text-sm text-muted-foreground">{rangeLabel}</div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        {showPageSize && onPageSizeChange ? (
          <div className="flex items-center gap-2">
            <p className="whitespace-nowrap text-sm font-medium text-slate-700">
              Rows per page
            </p>
            <Select
              value={`${pageSize}`}
              onValueChange={(value) => onPageSizeChange(Number(value))}
            >
              <SelectTrigger className="h-8 w-[70px]">
                <SelectValue placeholder={pageSize} />
              </SelectTrigger>
              <SelectContent side="top">
                {pageSizeOptions.map((size) => (
                  <SelectItem key={size} value={`${size}`}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <Pagination className="mx-0 w-auto justify-start sm:justify-end">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                onClick={() => onPageChange(Math.max(0, pageIndex - 1))}
                disabled={!prevEnabled}
              />
            </PaginationItem>

            {items.map((item, index) =>
              item === "ellipsis" ? (
                <PaginationItem key={`ellipsis-${index}`}>
                  <PaginationEllipsis />
                </PaginationItem>
              ) : (
                <PaginationItem key={item}>
                  <PaginationLink
                    isActive={item === currentPage}
                    onClick={() => onPageChange(item - 1)}
                  >
                    {item}
                  </PaginationLink>
                </PaginationItem>
              ),
            )}

            <PaginationItem>
              <PaginationNext
                onClick={() => onPageChange(pageIndex + 1)}
                disabled={!nextEnabled}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      </div>
    </div>
  )
}

interface DataTablePaginationProps<TData> {
  table: Table<TData>
  showSelected?: boolean
}

export function DataTablePagination<TData>({
  table,
  showSelected,
}: DataTablePaginationProps<TData>) {
  const { pageIndex, pageSize } = table.getState().pagination
  const filtered = table.getFilteredRowModel().rows.length
  const selected = table.getFilteredSelectedRowModel().rows.length
  const hasSelectionColumn = table
    .getAllColumns()
    .some((column) => column.id === "select")

  return (
    <DataTablePaginationControls
      pageIndex={pageIndex}
      pageSize={pageSize}
      pageCount={table.getPageCount()}
      canPreviousPage={table.getCanPreviousPage()}
      canNextPage={table.getCanNextPage()}
      onPageChange={(next) => table.setPageIndex(next)}
      onPageSizeChange={(size) => table.setPageSize(size)}
      totalRows={filtered}
      selectedRows={selected}
      showSelected={showSelected ?? hasSelectionColumn}
    />
  )
}
