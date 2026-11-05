"use client"

import * as React from "react"
import { CalendarDays, Check, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { DateInput } from "@/components/ui/date-input"

export type DateFilterField = "createdAt" | "updatedAt"
export type DateFilterPreset = "all" | "today" | "last7" | "thisMonth" | "lastMonth" | "custom"

export type DateFilterValue = {
  field: DateFilterField
  preset: DateFilterPreset
  /** yyyy-mm-dd, inclusive — only for `custom`. */
  from?: string
  to?: string
}

export const EMPTY_DATE_FILTER: DateFilterValue = { field: "createdAt", preset: "all" }

const FIELD_LABEL: Record<DateFilterField, string> = {
  createdAt: "Created",
  updatedAt: "Updated",
}

const PRESETS: { value: Exclude<DateFilterPreset, "all">; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "last7", label: "Last 7 days" },
  { value: "thisMonth", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "custom", label: "Custom range" },
]

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function parseLocalDate(s: string | undefined): Date | null {
  const m = s ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

/** [from, to) bounds in local time; null bound = open. */
export function dateFilterBounds(
  value: DateFilterValue,
  now = new Date(),
): { from: Date | null; to: Date | null } | null {
  const today = startOfDay(now)
  const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
  switch (value.preset) {
    case "today":
      return { from: today, to: addDays(today, 1) }
    case "last7":
      return { from: addDays(today, -6), to: addDays(today, 1) }
    case "thisMonth":
      return {
        from: new Date(today.getFullYear(), today.getMonth(), 1),
        to: new Date(today.getFullYear(), today.getMonth() + 1, 1),
      }
    case "lastMonth":
      return {
        from: new Date(today.getFullYear(), today.getMonth() - 1, 1),
        to: new Date(today.getFullYear(), today.getMonth(), 1),
      }
    case "custom": {
      const from = parseLocalDate(value.from)
      const to = parseLocalDate(value.to)
      if (!from && !to) return null
      return { from, to: to ? addDays(to, 1) : null }
    }
    default:
      return null
  }
}

function timestampOf(row: unknown, field: DateFilterField): number | null {
  if (!row || typeof row !== "object") return null
  const raw = (row as Record<string, unknown>)[field]
  if (raw == null || raw === "") return null
  const t = raw instanceof Date ? raw.getTime() : new Date(String(raw)).getTime()
  return Number.isNaN(t) ? null : t
}

/** Which timestamp fields the rows actually carry. */
export function availableDateFields(rows: readonly unknown[]): DateFilterField[] {
  const sample = rows.slice(0, 50)
  return (["createdAt", "updatedAt"] as const).filter((f) =>
    sample.some((r) => timestampOf(r, f) != null),
  )
}

/** Keep the rows whose `createdAt` / `updatedAt` falls in the chosen range. */
export function applyDateFilter<T>(rows: T[], value: DateFilterValue): T[] {
  const bounds = dateFilterBounds(value)
  if (!bounds) return rows
  const from = bounds.from?.getTime() ?? -Infinity
  const to = bounds.to?.getTime() ?? Infinity
  return rows.filter((r) => {
    const t = timestampOf(r, value.field)
    return t != null && t >= from && t < to
  })
}

function summary(value: DateFilterValue): string | null {
  if (value.preset === "all") return null
  if (value.preset === "custom") {
    if (!value.from && !value.to) return null
    const fmt = (s?: string) => {
      const d = parseLocalDate(s)
      return d ? d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "…"
    }
    return `${fmt(value.from)} – ${fmt(value.to)}`
  }
  return PRESETS.find((p) => p.value === value.preset)?.label ?? null
}

/**
 * "Created / Updated" date-range filter for DataTable toolbars. Controlled;
 * pair with `applyDateFilter` (DataTable does this for you via `dateFilter`).
 */
export function DataTableDateFilter({
  value,
  onChange,
  fields = ["createdAt", "updatedAt"],
  className,
}: {
  value: DateFilterValue
  onChange: (next: DateFilterValue) => void
  fields?: DateFilterField[]
  className?: string
}) {
  const [open, setOpen] = React.useState(false)
  const active = summary(value)
  const field = fields.includes(value.field) ? value.field : fields[0] ?? "createdAt"

  return (
    <div className={cn("inline-flex items-center", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn(
              "h-8 gap-1.5 border-dashed border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50",
              active && "border-solid border-slate-300 bg-slate-50 text-slate-900",
              active && "rounded-r-none",
            )}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            {active ? (
              <>
                <span className="text-slate-500">{FIELD_LABEL[field]}:</span>
                <span>{active}</span>
              </>
            ) : (
              "Date"
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 p-2">
          {fields.length > 1 && (
            <div className="mb-2 grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-1">
              {fields.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onChange({ ...value, field: f })}
                  className={cn(
                    "h-7 rounded text-xs font-medium transition-colors",
                    field === f
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-900",
                  )}
                >
                  {FIELD_LABEL[f]} at
                </button>
              ))}
            </div>
          )}
          <div className="space-y-0.5">
            {PRESETS.map((p) => {
              const selected = value.preset === p.value
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => {
                    onChange({ ...value, field, preset: p.value })
                    if (p.value !== "custom") setOpen(false)
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50",
                    selected && "bg-slate-50 font-medium text-slate-900",
                  )}
                >
                  {p.label}
                  {selected && <Check className="h-3.5 w-3.5 text-slate-700" />}
                </button>
              )
            })}
          </div>
          {value.preset === "custom" && (
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2">
              <label className="space-y-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                From
                <DateInput
                  value={value.from ?? ""}
                  max={value.to || undefined}
                  onChange={(e) => onChange({ ...value, field, from: e.target.value || undefined })}
                  className="h-8 px-2 text-xs"
                />
              </label>
              <label className="space-y-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                To
                <DateInput
                  value={value.to ?? ""}
                  min={value.from || undefined}
                  onChange={(e) => onChange({ ...value, field, to: e.target.value || undefined })}
                  className="h-8 px-2 text-xs"
                />
              </label>
            </div>
          )}
        </PopoverContent>
      </Popover>
      {active && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Clear date filter"
          className="h-8 rounded-l-none border-l-0 border-slate-300 bg-slate-50 px-1.5 text-slate-500 hover:text-slate-900"
          onClick={() => onChange({ ...EMPTY_DATE_FILTER, field })}
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  )
}
