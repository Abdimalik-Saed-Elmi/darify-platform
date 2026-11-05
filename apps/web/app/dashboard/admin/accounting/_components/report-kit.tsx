"use client";

import { DateInput } from "@/components/ui/date-input";
import type { ReactNode } from "react";
import Link from "@/lib/portal-link";
import { AlertTriangle, CalendarDays, Check, Download, Printer, X } from "lucide-react";
import { formatMoney } from "@/lib/money";
import { Button } from "@/components/ui/button";
import {
  BizTable,
  ErrorState,
  fieldCls,
  mutedLabel,
  num,
  Segmented,
  sectionTitleCls,
  SkeletonBar,
  StatusPill,
  surface,
  td,
  tfootRow,
  th,
  tr,
} from "@/components/business-kit";
import { cn } from "@/lib/utils";
import { BooksNotStartedNotice } from "./AccountingShell";
import { fmtDay, type BooksMeta } from "./accounting-api";

/**
 * Building blocks shared by the accounting reports, on top of the business
 * kit: date filters, Print / CSV actions, money cells, statement rows,
 * skeletons, the Balanced pill and the books-status notices.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** Today as "YYYY-MM-DD" in the viewer's calendar. */
export function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The first day of this month as "YYYY-MM-DD". */
export function monthStartInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

/** "YYYY-MM-DD" → "7 Oct 2026" (no timezone shift). */
export function fmtDayKey(day: string | null | undefined): string {
  if (!day) return "—";
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** Quick period presets for the period reports. */
export function periodPresets(): { label: string; from: string; to: string }[] {
  const now = new Date();
  const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const y = now.getFullYear();
  const m = now.getMonth();
  return [
    { label: "This month", from: ymd(new Date(y, m, 1)), to: ymd(now) },
    { label: "Last month", from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) },
    { label: "This quarter", from: ymd(new Date(y, Math.floor(m / 3) * 3, 1)), to: ymd(now) },
    { label: "This year", from: ymd(new Date(y, 0, 1)), to: ymd(now) },
    { label: "Last year", from: ymd(new Date(y - 1, 0, 1)), to: ymd(new Date(y - 1, 11, 31)) },
  ];
}

export const money = (n: number) => formatMoney(n);

/** Percent change from `prev` to `cur`, or null when there is nothing to compare with. */
export function pctChange(cur: number, prev: number | null | undefined): number | null {
  if (prev === null || prev === undefined || Math.round(prev * 100) === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

/** "+12.5%" / "−3.0%". */
export function fmtPct(p: number): string {
  const r = Math.round(p * 10) / 10;
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(1)}%`;
}

/** A tabular amount; negatives in rose, zero as a dash when asked. */
export function Amount({ value, dashZero = false, className }: { value: number; dashZero?: boolean; className?: string }) {
  if (dashZero && Math.round(value * 100) === 0) return <span className={cn("text-slate-300 dark:text-muted-foreground", className)}>—</span>;
  return <span className={cn("tabular-nums", value < 0 && "text-rose-600", className)}>{money(value)}</span>;
}

/** Download rows as a CSV file. */
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Print + CSV buttons for a report's header. */
export function ReportActions({ onCsv }: { onCsv?: () => void }) {
  return (
    <div className="flex items-center gap-2 print:hidden">
      <Button type="button" variant="outline" size="sm" className="border-slate-300 bg-white" onClick={() => window.print()}>
        <Printer className="h-4 w-4" /> Print
      </Button>
      <Button type="button" size="sm" onClick={onCsv} disabled={!onCsv}>
        <Download className="h-4 w-4" /> CSV
      </Button>
    </div>
  );
}

/** The filter card above a report (hidden when printing). */
export function ReportFilters({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn(surface, "flex flex-wrap items-end gap-x-4 gap-y-3 p-4 print:hidden", className)}>{children}</section>
  );
}

export function DayField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={mutedLabel}>
        {label}
      </label>
      <DateInput id={id} value={value} required onValueChange={(v) => v && onChange(v)} className="w-full sm:w-[172px]" />
    </div>
  );
}

/** Period presets as a segmented control; the matching preset is highlighted. */
export function PresetButtons({
  from,
  to,
  onPick,
}: {
  from?: string;
  to?: string;
  onPick: (from: string, to: string) => void;
}) {
  const presets = periodPresets();
  const active = presets.find((p) => p.from === from && p.to === to)?.label ?? "";
  return (
    <div className="grid gap-1.5">
      <span className={mutedLabel}>Quick period</span>
      <Segmented<string>
        ariaLabel="Quick period"
        value={active}
        onChange={(label) => {
          const p = presets.find((x) => x.label === label);
          if (p) onPick(p.from, p.to);
        }}
        options={presets.map((p) => ({ value: p.label, label: p.label }))}
        className="h-9 [&>button]:h-8"
      />
    </div>
  );
}

/** "✓ Balanced" or "Out by $x" pill. */
export function BalancedPill({ balanced, difference, label = "Balanced" }: { balanced: boolean; difference: number; label?: string }) {
  return balanced ? (
    <StatusPill tone="success" dot={false} className="gap-1 px-2.5 py-1 text-xs">
      <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> {label}
    </StatusPill>
  ) : (
    <StatusPill tone="danger" dot={false} className="gap-1 px-2.5 py-1 text-xs">
      <X className="h-3.5 w-3.5" strokeWidth={2.5} /> Out by {money(difference)}
    </StatusPill>
  );
}

/** Card holding a report table: title block on top (also printed), then the table. */
export function ReportCard({
  title,
  subtitle,
  right,
  children,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn(surface, "overflow-hidden print:border-0 print:shadow-none", className)}>
      <ReportTitle title={title} subtitle={subtitle} right={right} />
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

/** Title block at the top of a report card. */
export function ReportTitle({ title, subtitle, right }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-border">
      <div className="min-w-0">
        <h2 className={sectionTitleCls}>{title}</h2>
        {subtitle ? <p className="mt-0.5 text-xs text-slate-500 dark:text-muted-foreground">{subtitle}</p> : null}
      </div>
      {right}
    </div>
  );
}

/** The table element used by every report. */
export const ReportTable = BizTable;

/** Header cell; pass `right` for money columns. */
export function Th({ children, right, className }: { children?: ReactNode; right?: boolean; className?: string }) {
  return <th className={cn(th, cellX, right && "text-right", className)}>{children}</th>;
}

/** Statement section band ("Assets", "Revenue"…). */
export function SectionBand({ title, colSpan, right }: { title: ReactNode; colSpan: number; right?: ReactNode }) {
  return (
    <tr className="bg-slate-50/60 dark:bg-muted/30">
      <td colSpan={right ? colSpan - 1 : colSpan} className={cn(mutedLabel, "border-b border-slate-100 px-3 py-2 sm:px-5 dark:border-border")}>
        {title}
      </td>
      {right ? <td className={cn(mutedLabel, num, "border-b border-slate-100 px-3 py-2 sm:px-5 dark:border-border")}>{right}</td> : null}
    </tr>
  );
}

/** A Ledger Account name linking to its page, with its code. */
export function AccountLink({ id, code, name, className }: { id: string; code?: string | null; name: string; className?: string }) {
  return (
    <Link
      href={`/dashboard/admin/accounting/ledger-accounts/${id}`}
      className={cn("text-slate-800 underline-offset-4 transition-colors hover:text-primary hover:underline dark:text-foreground", className)}
    >
      {code ? <span className="mr-2 tabular-nums text-slate-400">{code}</span> : null}
      {name}
    </Link>
  );
}

const cellX = "px-3 sm:px-5";

/** One statement line: label (indented) and one or more amounts. */
export function StatementLine({
  label,
  values,
  muted,
}: {
  label: ReactNode;
  values: { value: number; dashZero?: boolean; muted?: boolean }[];
  muted?: boolean;
}) {
  return (
    <tr className={tr}>
      <td className={cn(td, cellX, "pl-6 sm:pl-9", muted && "text-slate-400")}>{label}</td>
      {values.map((v, i) => (
        <td key={i} className={cn(td, cellX, num, v.muted && "text-slate-500")}>
          <Amount value={v.value} dashZero={v.dashZero} />
        </td>
      ))}
    </tr>
  );
}

/** An empty-section line. */
export function StatementEmpty({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr className={tr}>
      <td colSpan={colSpan} className={cn(td, cellX, "pl-6 text-[13px] italic text-slate-400 sm:pl-9")}>
        {children}
      </td>
    </tr>
  );
}

/** A section subtotal: semibold with a hairline on top. */
export function SubtotalRow({ label, values }: { label: ReactNode; values: { value: number; muted?: boolean }[] }) {
  return (
    <tr className="border-t border-slate-200 dark:border-border">
      <td className={cn(td, cellX, "border-t border-slate-200 font-semibold text-slate-900 dark:border-border dark:text-foreground")}>{label}</td>
      {values.map((v, i) => (
        <td
          key={i}
          className={cn(td, cellX, num, "border-t border-slate-200 font-semibold text-slate-900 dark:border-border dark:text-foreground", v.muted && "text-slate-500")}
        >
          <Amount value={v.value} />
        </td>
      ))}
    </tr>
  );
}

/** The grand total: double rule on top, larger type. */
export function GrandTotalRow({
  label,
  values,
  tone,
  labelSpan = 1,
}: {
  label: ReactNode;
  values: { value: number; muted?: boolean }[];
  tone?: "auto";
  labelSpan?: number;
}) {
  return (
    <tr className={tfootRow}>
      <td colSpan={labelSpan} className={cn(cellX, "border-t-2 border-slate-300 py-3 text-[15px] font-semibold dark:border-border")}>
        {label}
      </td>
      {values.map((v, i) => (
        <td
          key={i}
          className={cn(
            cellX,
            num,
            "border-t-2 border-slate-300 py-3 text-[15px] font-semibold dark:border-border",
            v.muted && "text-slate-500",
            tone === "auto" && !v.muted && (v.value < 0 ? "text-rose-600" : "text-emerald-700"),
          )}
        >
          {money(v.value)}
        </td>
      ))}
    </tr>
  );
}

/** Statement-shaped skeleton (title, then rows that match real row heights). */
export function ReportSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className={cn(surface, "overflow-hidden")} aria-busy>
      <div className="space-y-2 border-b border-slate-100 px-5 py-4 dark:border-border">
        <SkeletonBar className="h-4 w-40" />
        <SkeletonBar className="h-3 w-56" />
      </div>
      <div className="divide-y divide-slate-100 dark:divide-border">
        {Array.from({ length: rows }).map((_, i) =>
          i % 5 === 0 ? (
            <div key={i} className="bg-slate-50/60 px-5 py-2.5 dark:bg-muted/30">
              <SkeletonBar className="h-3 w-24" />
            </div>
          ) : (
            <div key={i} className="flex items-center justify-between gap-4 px-5 py-3 pl-9">
              <SkeletonBar className="h-4 w-1/2 max-w-xs" />
              <SkeletonBar className="h-4 w-24" />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

export function ReportError({ error }: { error: unknown }) {
  return (
    <div className={surface}>
      <ErrorState message={error instanceof Error ? error.message : "Could not load the report"} />
    </div>
  );
}

/** An amber notice strip (warnings above a report). */
export function Callout({
  children,
  action,
  tone = "warning",
  icon,
  className,
}: {
  children: ReactNode;
  action?: ReactNode;
  tone?: "warning" | "neutral";
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between",
        tone === "warning"
          ? "border-amber-200/80 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
          : cn(surface, "text-slate-600 dark:text-muted-foreground"),
        className,
      )}
    >
      <div className="flex items-start gap-2.5">
        <span className={cn("mt-0.5 shrink-0 [&_svg]:h-4 [&_svg]:w-4", tone === "warning" ? "text-amber-600" : "text-slate-400")}>
          {icon ?? <AlertTriangle />}
        </span>
        <div className="min-w-0">{children}</div>
      </div>
      {action ? <div className="shrink-0 pl-6 sm:pl-0">{action}</div> : null}
    </div>
  );
}

/** Books not started, or Opening Balances not confirmed yet: say so above a report. */
export function BooksStatusNotice({ meta }: { meta: BooksMeta | undefined }) {
  if (!meta) return null;
  if (!meta.booksStartDate) return <BooksNotStartedNotice />;
  if (meta.openingBalancesConfirmed) return null;
  return (
    <Callout
      className="print:hidden"
      action={
        <Link href="/dashboard/admin/accounting/system-start#balances" className="font-medium underline underline-offset-4 hover:text-amber-950">
          Review Opening Balances
        </Link>
      }
    >
      The Opening Balances at {fmtDay(meta.booksStartDate)} are not confirmed yet, so balances from before that date are missing.
    </Callout>
  );
}
