"use client";

import { useState } from "react";
import { CalendarRange } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MonthPicker } from "@/components/ui/month-picker";
import { cn } from "@/lib/utils";
import { formatPeriodRange, monthBounds, wholeMonthOf } from "@/lib/billing-period";
import { DateInput } from "@/components/ui/date-input";

export type PeriodValue = { start: string; end: string };

type Props = {
  value: PeriodValue;
  onChange: (next: PeriodValue) => void;
  label?: string;
  invalid?: boolean;
  disabled?: boolean;
  className?: string;
};

/**
 * Billing Period of one charge on an Invoice: a month picker, with a
 * "Custom range" switch for partial months or multi-month periods.
 */
export function ChargePeriodPicker({
  value,
  onChange,
  label = "Billing period",
  invalid,
  disabled,
  className,
}: Props) {
  const month = wholeMonthOf(value.start, value.end);
  const [custom, setCustom] = useState(() => !!value.start && !month);
  const showCustom = custom || (!!value.start && !month);
  const endBeforeStart = !!value.start && !!value.end && value.end < value.start;

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
          <CalendarRange className="h-3.5 w-3.5 text-slate-400" />
          {label}
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (showCustom) {
              // Back to whole months: snap to the start's month.
              const m = (value.start || new Date().toISOString()).slice(0, 7);
              onChange(monthBounds(m));
              setCustom(false);
            } else {
              setCustom(true);
            }
          }}
          className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-40"
        >
          {showCustom ? "Whole month" : "Custom range"}
        </button>
      </div>
      {showCustom ? (
        <div className="grid grid-cols-2 gap-2">
          <DateInput
            value={value.start}
            disabled={disabled}
            aria-label={`${label} start`}
            onChange={(e) => onChange({ ...value, start: e.target.value })}
            className={cn("bg-white", (invalid || endBeforeStart) && "border-red-300")}
          />
          <DateInput
            value={value.end}
            disabled={disabled}
            aria-label={`${label} end`}
            onChange={(e) => onChange({ ...value, end: e.target.value })}
            className={cn("bg-white", (invalid || endBeforeStart) && "border-red-300")}
          />
        </div>
      ) : (
        <MonthPicker
          value={month ?? ""}
          disabled={disabled}
          invalid={invalid}
          aria-label={label}
          onChange={(m) => onChange(monthBounds(m))}
        />
      )}
      {value.start && value.end && !endBeforeStart && (
        <p className="text-[11px] tabular-nums text-slate-500">
          {formatPeriodRange(value.start, value.end)}
        </p>
      )}
      {endBeforeStart && (
        <p className="text-[11px] font-medium text-red-600">End is before start</p>
      )}
    </div>
  );
}
