"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MonthPicker as GridMonthPicker } from "@/components/ui/month-picker";
import { cn } from "@/lib/utils";
import { monthKey } from "@/lib/owner-invoices";

/** Numbered step card — same look as the tenant CreateInvoiceForm SectionCard. */
export function SectionCard({
  step,
  title,
  description,
  icon: Icon,
  children,
  aside,
  flush = false,
}: {
  step: number;
  title: string;
  description: string;
  icon: LucideIcon;
  children: ReactNode;
  aside?: ReactNode;
  /** No body padding (tables). */
  flush?: boolean;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-linear-to-r from-slate-50 to-white px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
            <Icon className="h-4.5 w-4.5" />
            <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-indigo-600 text-[10px] font-bold">
              {step}
            </span>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500">{description}</p>
          </div>
        </div>
        {aside}
      </header>
      <div className={flush ? undefined : "p-5"}>{children}</div>
    </section>
  );
}

export function FieldLabel({ children, required }: { children: ReactNode; required?: boolean }) {
  return (
    <Label className="text-xs font-medium uppercase tracking-wide text-slate-500">
      {children}
      {required && <span className="ml-0.5 text-red-500">*</span>}
    </Label>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className={cn("mt-0.5 truncate text-sm font-semibold text-slate-900", tone)}>{value}</p>
    </div>
  );
}

const QUICK_MONTHS = [
  { label: "Last month", offset: -1 },
  { label: "This month", offset: 0 },
  { label: "Next month", offset: 1 },
];

/** "YYYY-MM" month-grid picker with Last / This / Next month shortcuts (AutoGenerateInvoices pattern). */
export function MonthPicker({
  id,
  value,
  onChange,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div id={id} className={cn("space-y-1.5", className)}>
      <GridMonthPicker
        value={value}
        onChange={onChange}
        aria-label="Billing month"
        className="h-10"
      />
      <div className="flex flex-wrap gap-1">
        {QUICK_MONTHS.map((m) => {
          const key = monthKey(m.offset);
          return (
            <Button
              key={m.label}
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                "h-7 px-2 text-xs",
                value === key && "bg-indigo-50 text-indigo-700 hover:bg-indigo-100",
              )}
              onClick={() => onChange(key)}
            >
              {m.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
