"use client";

import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useInBrowser } from "@/hooks/use-in-browser";
import { cn } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** "2026-09" → "September 2026". */
export function formatMonthValue(value: string): string {
  const [y, m] = value.split("-").map(Number);
  if (!y || !m) return "";
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

type Props = {
  /** "YYYY-MM", or "" for none. */
  value: string;
  onChange: (month: string) => void;
  /** Earliest / latest selectable month, "YYYY-MM". */
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  "aria-label"?: string;
};

/**
 * Month picker: a button that opens a year header and a 4×3 grid of months.
 * Use this wherever a Billing Period or report month is chosen.
 */
export function MonthPicker({
  value,
  onChange,
  min,
  max,
  placeholder = "Select month",
  disabled,
  invalid,
  className,
  "aria-label": ariaLabel,
}: Props) {
  const [open, setOpen] = useState(false);
  // A field that starts at "this month" may start at another month on the server.
  const inBrowser = useInBrowser();
  const selectedYear = value ? Number(value.slice(0, 4)) : new Date().getFullYear();
  const [year, setYear] = useState(selectedYear);
  const today = currentMonth();

  const outOfRange = (m: string) => (!!min && m < min) || (!!max && m > max);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setYear(selectedYear);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn(
            "h-9 w-full justify-start gap-2 bg-white px-3 text-left font-normal",
            !value && "text-slate-400",
            invalid && "border-red-300",
            className,
          )}
        >
          <CalendarDays className="size-4 shrink-0 text-slate-400" />
          <span className="truncate">{value ? (inBrowser ? formatMonthValue(value) : "\u00a0") : placeholder}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[17rem] p-3">
        <div className="mb-2 flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Previous year"
            disabled={!!min && `${year - 1}-12` < min}
            onClick={() => setYear((y) => y - 1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="text-sm font-semibold tabular-nums text-slate-900">{year}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Next year"
            disabled={!!max && `${year + 1}-01` > max}
            onClick={() => setYear((y) => y + 1)}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {MONTHS.map((label, i) => {
            const m = `${year}-${pad(i + 1)}`;
            const selected = m === value;
            const isToday = m === today;
            return (
              <button
                key={m}
                type="button"
                disabled={outOfRange(m)}
                onClick={() => {
                  onChange(m);
                  setOpen(false);
                }}
                className={cn(
                  "h-9 rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-30",
                  selected
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700",
                  !selected && isToday && "ring-1 ring-inset ring-indigo-300",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex justify-between border-t border-slate-100 pt-2">
          <button
            type="button"
            className="text-xs font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-40"
            disabled={outOfRange(today)}
            onClick={() => {
              onChange(today);
              setOpen(false);
            }}
          >
            This month
          </button>
          <button
            type="button"
            className="text-xs text-slate-500 hover:text-slate-800"
            onClick={() => setOpen(false)}
          >
            Close
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
