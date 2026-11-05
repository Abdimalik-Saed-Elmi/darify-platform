import * as React from "react"
import { Cross2Icon, MixerHorizontalIcon } from "@radix-ui/react-icons"
import { Search } from "lucide-react"
import { Table } from "@tanstack/react-table"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { DataTableDropdownFilter } from "./data-table-dropdown-filter"
import { cn } from "@/lib/utils"

interface DataTableToolbarProps<TData> {
  table: Table<TData>
  filterColumn?: string
  searchColumn?: string
  searchPlaceholder?: string
  filterOptions?: Record<string, { label: string, value: string }[]>
  filterTitle?: string
  /** Extra controls after the built-in filters (e.g. the date filter). */
  extraFilters?: React.ReactNode
}

export function DataTableToolbar<TData>({
  table,
  filterColumn,
  searchColumn,
  searchPlaceholder = "Search...",
  filterOptions,
  filterTitle = "Type",
  extraFilters,
}: DataTableToolbarProps<TData>) {
  const isFiltered = table.getState().columnFilters.length > 0

  return (
    <div className="flex items-center gap-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {searchColumn && (
          <div className="relative w-full max-w-[16.5rem]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder={searchPlaceholder}
              value={(table.getColumn(searchColumn)?.getFilterValue() as string) ?? ""}
              onChange={(event) =>
                table.getColumn(searchColumn)?.setFilterValue(event.target.value)
              }
              className="h-8 border-slate-200 bg-white pl-8 text-sm shadow-none placeholder:text-slate-400"
            />
          </div>
        )}
        
        {/* Type Filters */}
        {filterColumn && filterOptions && filterOptions[filterColumn] && table.getColumn(filterColumn) && (
          <DataTableDropdownFilter
            column={table.getColumn(filterColumn)}
            title={filterTitle}
            options={filterOptions[filterColumn]}
          />
        )}
        
        {/* Status Filters */}
        {filterOptions && filterOptions["isActive"] && filterColumn !== "isActive" && (
          <DataTableDropdownFilter
            column={table.getColumn("isActive")}
            title="Status"
            options={filterOptions["isActive"]}
          />
        )}

        {filterOptions && filterOptions["status"] && filterColumn !== "status" && (
          <DataTableDropdownFilter
            column={table.getColumn("status")}
            title="Status"
            options={filterOptions["status"]}
          />
        )}

        {filterOptions &&
          filterOptions["utilityType"] &&
          filterColumn !== "utilityType" &&
          table.getColumn("utilityType") && (
          <DataTableDropdownFilter
            column={table.getColumn("utilityType")}
            title="Type"
            options={filterOptions["utilityType"]}
          />
        )}

        {filterOptions && filterOptions["leaseStatus"] && filterColumn !== "leaseStatus" && (
          <DataTableDropdownFilter
            column={table.getColumn("leaseStatus")}
            title="Lease"
            options={filterOptions["leaseStatus"]}
          />
        )}
        
        {extraFilters}

        {isFiltered && (
          <Button
            variant="ghost"
            onClick={() => table.resetColumnFilters()}
            className="h-8 px-2 text-xs text-slate-600 lg:px-2.5"
          >
            Reset
            <Cross2Icon className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        )}
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0 gap-1.5 border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            onClick={(e) => {
              e.stopPropagation();
            }}
          >
            <MixerHorizontalIcon className="h-3.5 w-3.5" />
            View
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[200px] p-2">
          <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Columns
          </p>
          <div className="space-y-1">
            {table
              .getAllColumns()
              .filter(column => column.getCanHide())
              .map(column => {
                return (
                  <label
                    key={column.id}
                    htmlFor={`column-${column.id}`}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm text-slate-700 hover:bg-slate-50",
                    )}
                  >
                    <input
                      id={`column-${column.id}`}
                      type="checkbox"
                      checked={column.getIsVisible()}
                      onChange={column.getToggleVisibilityHandler()}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                    />
                    <span className="truncate capitalize">{column.id}</span>
                  </label>
                )
              })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
