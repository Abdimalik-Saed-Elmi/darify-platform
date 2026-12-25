"use client";

import * as React from "react";
import { format, isValid, parse } from "date-fns";
import { CalendarDays, X } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useInBrowser } from "@/hooks/use-in-browser";
import { cn } from "@/lib/utils";

/** The change a native date input would report: `e.target.value` is "YYYY-MM-DD" ("" when cleared). */
export type DateInputChangeEvent = { target: { value: string; name?: string }; currentTarget: { value: string; name?: string }; type: "change" };

export type DateInputProps = {
  id?: string;
  name?: string;
  /** "YYYY-MM-DD" (a Date is accepted too). */
  value?: string | Date | null;
  defaultValue?: string;
  onChange?: (e: DateInputChangeEvent) => void;
  /** Called with "YYYY-MM-DD" ("" when cleared). */
  onValueChange?: (value: string) => void;
  onBlur?: () => void;
  /** Earliest / latest day that can be picked ("YYYY-MM-DD"). */
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean | "true" | "false";
  /** Show a Clear button (default: when not required). */
  clearable?: boolean;
  /** Props a native date input accepted that mean nothing here (kept so call sites need no change). */
  autoFocus?: boolean;
  readOnly?: boolean;
  step?: string | number;
  title?: string;
  form?: string;
  "aria-describedby"?: string;
};

const toDay = (v: string | Date | null | undefined): Date | undefined => {
  if (!v) return undefined;
  if (v instanceof Date) return isValid(v) ? v : undefined;
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = parse(s, "yyyy-MM-dd", new Date());
  return isValid(d) ? d : undefined;
};
const ymd = (d: Date) => format(d, "yyyy-MM-dd");

/**
 * A date field that opens a calendar (month / year dropdowns, Today, Clear) —
 * a drop-in for `<Input type="date">`: same value ("YYYY-MM-DD"), same
 * `onChange(e)` with `e.target.value`, works with react-hook-form's `{...field}`.
 */
export const DateInput = React.forwardRef<HTMLButtonElement, DateInputProps>(function DateInput(
  { id, name, value, defaultValue, onChange, onValueChange, onBlur, min, max, disabled, required, placeholder = "Pick a date", className, clearable, title, ...rest },
  ref,
) {
  const [open, setOpen] = React.useState(false);
  // A field that starts at "today" may start at another day on the server.
  const inBrowser = useInBrowser();
  const [inner, setInner] = React.useState<string>(defaultValue ?? "");
  const controlled = value !== undefined;
  const selected = toDay(controlled ? value : inner);
  const minDay = toDay(min);
  const maxDay = toDay(max);
  const canClear = (clearable ?? !required) && !!selected && !disabled;

  const emit = (next: string) => {
    if (!controlled) setInner(next);
    const ev: DateInputChangeEvent = { target: { value: next, name }, currentTarget: { value: next, name }, type: "change" };
    onChange?.(ev);
    onValueChange?.(next);
    onBlur?.();
  };

  const disabledDays = [...(minDay ? [{ before: minDay }] : []), ...(maxDay ? [{ after: maxDay }] : [])];
  const today = new Date();
  const todayAllowed = (!minDay || ymd(today) >= ymd(minDay)) && (!maxDay || ymd(today) <= ymd(maxDay));
  const year = (selected ?? today).getFullYear();

  return (
    <Popover open={open} onOpenChange={(o) => (!disabled ? setOpen(o) : undefined)}>
      <div className={cn("relative", className?.includes("w-") ? "" : "w-full")}>
        <PopoverTrigger asChild>
          <button
            ref={ref}
            id={id}
            type="button"
            name={name}
            disabled={disabled}
            aria-label={rest["aria-label"]}
            aria-describedby={rest["aria-describedby"]}
            title={title}
            aria-invalid={rest["aria-invalid"]}
            aria-haspopup="dialog"
            className={cn(
              "flex h-9 w-full items-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-left text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition-[border-color,box-shadow] hover:border-slate-400 focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-rose-400 dark:border-input dark:bg-input/30",
              canClear && "pr-8",
              className,
            )}
          >
            <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />
            <span className={cn("truncate tabular-nums", !selected && "text-slate-400")}>{selected ? (inBrowser ? format(selected, "d MMM yyyy") : "\u00a0") : placeholder}</span>
          </button>
        </PopoverTrigger>
        {canClear ? (
          <button
            type="button"
            aria-label="Clear date"
            onClick={() => emit("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className="w-auto max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-xl border-slate-200 bg-white bg-none p-0 text-slate-900 shadow-[0_12px_40px_-12px_rgba(15,23,42,0.35)] dark:bg-card"
      >
        <Calendar
          mode="single"
          captionLayout="dropdown"
          selected={selected}
          defaultMonth={selected ?? maxDay ?? today}
          startMonth={minDay ?? new Date(year - 15, 0)}
          endMonth={maxDay ?? new Date(year + 10, 11)}
          disabled={disabledDays}
          onSelect={(d) => {
            if (d) {
              emit(ymd(d));
              setOpen(false);
            }
          }}
        />
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-3 py-2">
          <button
            type="button"
            disabled={!todayAllowed}
            onClick={() => {
              emit(ymd(today));
              setOpen(false);
            }}
            className="rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-orange-50 disabled:opacity-40"
          >
            Today
          </button>
          {canClear ? (
            <button
              type="button"
              onClick={() => {
                emit("");
                setOpen(false);
              }}
              className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100"
            >
              Clear
            </button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
});
