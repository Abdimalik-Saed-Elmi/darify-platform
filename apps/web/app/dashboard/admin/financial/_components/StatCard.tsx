"use client";

import React from "react";
import { cn } from "@/lib/utils";

const TONE_STYLES = {
  default: {
    bar: "from-slate-200 via-slate-300 to-slate-200",
    icon: "bg-slate-100 [&_svg]:text-slate-600",
  },
  rent: {
    bar: "from-blue-400 via-blue-500 to-emerald-400",
    icon: "bg-blue-50 [&_svg]:text-blue-600",
  },
  deposit: {
    bar: "from-violet-400 via-violet-500 to-purple-400",
    icon: "bg-violet-50 [&_svg]:text-violet-600",
  },
  collected: {
    bar: "from-emerald-400 via-emerald-500 to-teal-400",
    icon: "bg-emerald-50 [&_svg]:text-emerald-600",
  },
  outstanding: {
    bar: "from-amber-400 via-orange-500 to-red-400",
    icon: "bg-amber-50 [&_svg]:text-amber-700",
  },
  pending: {
    bar: "from-amber-300 via-amber-400 to-yellow-400",
    icon: "bg-amber-50 [&_svg]:text-amber-600",
  },
  overdue: {
    bar: "from-red-400 via-red-500 to-rose-500",
    icon: "bg-red-50 [&_svg]:text-red-600",
  },
  paid: {
    bar: "from-emerald-400 via-teal-500 to-cyan-400",
    icon: "bg-emerald-50 [&_svg]:text-emerald-600",
  },
  partial: {
    bar: "from-sky-400 via-blue-500 to-indigo-400",
    icon: "bg-sky-50 [&_svg]:text-sky-600",
  },
} as const;

export type StatCardTone = keyof typeof TONE_STYLES;

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  iconClass,
  tone = "default",
}: {
  label: string;
  value: number | string;
  sub?: string;
  icon: React.ElementType;
  iconClass?: string;
  tone?: StatCardTone;
}) {
  const styles = TONE_STYLES[tone] ?? TONE_STYLES.default;
  return (
    <div className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white px-4 py-4 shadow-sm transition-all hover:border-slate-300 hover:shadow-md">
      <div
        className={cn(
          "absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r opacity-80 transition-opacity group-hover:opacity-100",
          styles.bar,
        )}
      />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            {label}
          </p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
            {value}
          </p>
          {sub && (
            <p className="mt-1 truncate text-xs text-slate-500">{sub}</p>
          )}
        </div>
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-sm",
            styles.icon,
            iconClass,
          )}
        >
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}
