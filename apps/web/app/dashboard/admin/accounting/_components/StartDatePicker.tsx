"use client";

import { useState } from "react";
import { format, isValid, parse } from "date-fns";
import { CalendarDays, ChevronDown, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const parseDay = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = parse(v, "yyyy-MM-dd", new Date());
  return isValid(d) ? d : undefined;
};

/**
 * Pick the System Start Date on a calendar: month / year dropdowns, no future
 * days, and the Company's first recorded day marked (with a one-click "Use").
 * Value and onChange are "YYYY-MM-DD".
 */
export function StartDatePicker({
  id,
  value,
  onChange,
  firstActivity,
  current,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  /** "YYYY-MM-DD" of the first recorded day, and what it was. */
  firstActivity?: { day: string; what: string } | null;
  /** The saved start date, marked on the calendar. */
  current?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = parseDay(value);
  const first = firstActivity ? parseDay(firstActivity.day) : undefined;
  const saved = current ? parseDay(current) : undefined;
  const today = new Date();

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            className="h-10 w-64 justify-between border-slate-300 bg-white px-3 font-normal hover:bg-slate-50"
          >
            <span className={cn("flex items-center gap-2", !selected && "text-slate-500")}>
              <CalendarDays className="h-4 w-4 text-slate-400" />
              {selected ? format(selected, "EEEE, d MMM yyyy") : "Choose a date"}
            </span>
            <ChevronDown className="h-4 w-4 text-slate-400" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="w-auto max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-xl border-slate-200 bg-white bg-none p-0 text-slate-900 shadow-[0_12px_40px_-12px_rgba(15,23,42,0.35)]"
        >
          <Calendar
            mode="single"
            captionLayout="dropdown"
            selected={selected}
            defaultMonth={selected ?? first ?? today}
            startMonth={new Date(2015, 0)}
            endMonth={today}
            disabled={{ after: today }}
            modifiers={{ first: first ? [first] : [], saved: saved ? [saved] : [] }}
            modifiersClassNames={{
              first: "relative after:absolute after:bottom-1 after:left-1/2 after:h-1 after:w-1 after:-translate-x-1/2 after:rounded-full after:bg-emerald-500",
              saved: "relative before:absolute before:inset-0.5 before:rounded-md before:ring-1 before:ring-orange-400",
            }}
            onSelect={(d) => {
              if (d) {
                onChange(format(d, "yyyy-MM-dd"));
                setOpen(false);
              }
            }}
          />
          <div className="space-y-2 border-t border-slate-100 px-3 py-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-500">
              {first ? (
                <span className="flex items-center gap-1.5" title={firstActivity?.what}>
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> First recorded day
                </span>
              ) : null}
              {saved ? (
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm ring-1 ring-orange-400" /> Current start
                </span>
              ) : null}
            </div>
            <div className="flex gap-1.5">
              {first ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 border-slate-300 text-xs"
                  onClick={() => {
                    onChange(firstActivity!.day);
                    setOpen(false);
                  }}
                >
                  First recorded day
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 border-slate-300 text-xs"
                onClick={() => {
                  onChange(format(today, "yyyy-MM-dd"));
                  setOpen(false);
                }}
              >
                Today
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {firstActivity && value !== firstActivity.day ? (
        <button
          type="button"
          onClick={() => onChange(firstActivity.day)}
          className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-left text-xs text-emerald-800 transition-colors hover:bg-emerald-100"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>
            Records start on <b>{format(parseDay(firstActivity.day)!, "d MMM yyyy")}</b> ({firstActivity.what}). Use it to keep the
            full history — nothing is brought forward.
          </span>
        </button>
      ) : null}
    </div>
  );
}
