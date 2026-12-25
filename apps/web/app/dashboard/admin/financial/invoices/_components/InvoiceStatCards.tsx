"use client";

import React from "react";
import {
  Building2,
  Shield,
  TrendingUp,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { InvoiceListStats } from "../../_components/list-stats";
import { formatMoney } from "../../_components/types";
import { CHARGE_LABELS, UTILITY_CHARGE_TYPES } from "@/lib/charges";
import { CurrencyIcon } from "@/components/ui/currency-icon";

export type BreakdownCardProps = {
  title: string;
  icon: LucideIcon;
  billed: number;
  /** null: not known for every row of the card (a manager's part of an Owner Invoice). Shown as a dash, never as 0. */
  paid: number | null;
  /** null as `paid` is. */
  outstanding: number | null;
  accent: "blue" | "violet" | "emerald" | "sky";
  /** Optional per-charge lines (e.g. each Utility Charge). */
  details?: Array<{ label: string; paid: number; outstanding: number }>;
};

const ACCENT = {
  blue: {
    border: "border-blue-200/80",
    headerBg: "bg-gradient-to-r from-blue-50 to-blue-100/60",
    headerText: "text-blue-900",
    iconBg: "bg-blue-100 text-blue-600",
    bar: "from-blue-400 via-blue-500 to-blue-400",
  },
  violet: {
    border: "border-violet-200/80",
    headerBg: "bg-gradient-to-r from-violet-50 to-purple-100/60",
    headerText: "text-violet-900",
    iconBg: "bg-violet-100 text-violet-600",
    bar: "from-violet-400 via-violet-500 to-purple-400",
  },
  sky: {
    border: "border-sky-200/80",
    headerBg: "bg-gradient-to-r from-sky-50 to-cyan-100/60",
    headerText: "text-sky-900",
    iconBg: "bg-sky-100 text-sky-600",
    bar: "from-sky-400 via-sky-500 to-cyan-400",
  },
  emerald: {
    border: "border-emerald-200/80",
    headerBg: "bg-gradient-to-r from-emerald-50 to-teal-100/60",
    headerText: "text-emerald-900",
    iconBg: "bg-emerald-100 text-emerald-600",
    bar: "from-emerald-400 via-emerald-500 to-teal-400",
  },
} as const;

function MetricRow({
  label,
  value,
  variant,
}: {
  label: string;
  value: string;
  variant: "neutral" | "paid" | "outstanding";
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "inline-block size-2 rounded-full",
            variant === "neutral" && "bg-slate-400",
            variant === "paid" && "bg-emerald-500",
            variant === "outstanding" && "bg-amber-500",
          )}
        />
        <span className="text-xs font-medium text-slate-600">{label}</span>
      </div>
      <span
        className={cn(
          "text-sm font-semibold tabular-nums",
          variant === "neutral" && "text-slate-800",
          variant === "paid" && "text-emerald-700",
          variant === "outstanding" && "text-amber-700",
        )}
      >
        {value}
      </span>
    </div>
  );
}

export function BreakdownCard({
  title,
  icon: Icon,
  billed,
  paid,
  outstanding,
  accent,
  details,
}: BreakdownCardProps) {
  const a = ACCENT[accent];
  const paidPct = paid != null && billed > 0 ? Math.min(100, (paid / billed) * 100) : 0;

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-xl border bg-white shadow-sm transition-all hover:shadow-md",
        a.border,
      )}
    >
      {/* Top gradient bar */}
      <div
        className={cn(
          "absolute inset-x-0 top-0 h-1 bg-gradient-to-r opacity-80 transition-opacity group-hover:opacity-100",
          a.bar,
        )}
      />

      {/* Card header */}
      <div className={cn("flex items-center gap-2.5 px-4 pb-2 pt-4", a.headerBg)}>
        <div
          className={cn(
            "flex size-8 items-center justify-center rounded-lg shadow-sm",
            a.iconBg,
          )}
        >
          <Icon className="size-4" />
        </div>
        <h3 className={cn("text-sm font-semibold tracking-tight", a.headerText)}>
          {title}
        </h3>
      </div>

      {/* Progress bar */}
      <div className="px-4 pt-2">
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div
            className={cn(
              "h-full rounded-full bg-gradient-to-r transition-all duration-500",
              paidPct >= 100
                ? "from-emerald-400 to-emerald-500"
                : paidPct > 0
                  ? "from-emerald-400 to-emerald-500"
                  : "from-slate-200 to-slate-200",
            )}
            style={{ width: `${paidPct}%` }}
          />
        </div>
        <p className="mt-1 text-right text-[10px] tabular-nums text-slate-400">
          {paid == null ? "—" : `${paidPct.toFixed(0)}% collected`}
        </p>
      </div>

      {/* Metrics */}
      <div className="space-y-2 px-4 pb-4">
        <MetricRow label="Billed" value={formatMoney(billed)} variant="neutral" />
        <MetricRow label="Paid" value={paid == null ? "—" : formatMoney(paid)} variant="paid" />
        <MetricRow
          label="Outstanding"
          value={outstanding == null ? "—" : formatMoney(outstanding)}
          variant="outstanding"
        />
        {details && details.length > 0 && (
          <div className="space-y-1 border-t border-slate-100 pt-2">
            {details.map((d) => (
              <div
                key={d.label}
                className="flex items-center justify-between gap-2 text-[11px] tabular-nums"
              >
                <span className="text-slate-500">{d.label}</span>
                <span>
                  <span className="text-emerald-700">{formatMoney(d.paid)} paid</span>
                  {d.outstanding > 0 && (
                    <span className="text-amber-700">
                      {" "}
                      · {formatMoney(d.outstanding)} due
                    </span>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function InvoiceStatCards({ stats }: { stats: InvoiceListStats }) {
  const utilityTypes = UTILITY_CHARGE_TYPES.filter(
    (t) => stats.billedByCharge[t] > 0 || stats.paidByCharge[t] > 0,
  );
  const utilitySum = (c: InvoiceListStats["billedByCharge"]) =>
    Math.round(utilityTypes.reduce((s, t) => s + c[t], 0) * 100) / 100;
  const hasUtilities = utilityTypes.length > 0;

  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-4 sm:grid-cols-2",
        hasUtilities ? "lg:grid-cols-4" : "lg:grid-cols-3",
      )}
    >
      <BreakdownCard
        title="Rent"
        icon={Building2}
        billed={stats.rentBilled}
        paid={stats.rentPaid}
        outstanding={stats.rentOutstanding}
        accent="blue"
      />
      <BreakdownCard
        title="Security Deposit"
        icon={Shield}
        billed={stats.depositBilled}
        paid={stats.depositPaid}
        outstanding={stats.depositOutstanding}
        accent="violet"
      />
      {hasUtilities && (
        <BreakdownCard
          title="Services"
          icon={Zap}
          billed={utilitySum(stats.billedByCharge)}
          paid={utilitySum(stats.paidByCharge)}
          outstanding={utilitySum(stats.outstandingByCharge)}
          accent="sky"
          details={utilityTypes.map((t) => ({
            label: CHARGE_LABELS[t],
            paid: stats.paidByCharge[t],
            outstanding: stats.outstandingByCharge[t],
          }))}
        />
      )}
      <BreakdownCard
        title="Total"
        icon={CurrencyIcon}
        billed={stats.totalBilled}
        paid={stats.totalPaid}
        outstanding={stats.totalOutstanding}
        accent="emerald"
      />
    </div>
  );
}
