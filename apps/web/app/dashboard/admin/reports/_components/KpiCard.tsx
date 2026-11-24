"use client";

import { Card } from "@/components/ui/card";
import type { LucideIcon } from "lucide-react";

export function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: LucideIcon;
  tone?: "default" | "success" | "warning" | "danger";
}) {
  const ring =
    tone === "success"
      ? "from-emerald-500/15 to-green-600/10"
      : tone === "warning"
        ? "from-amber-500/15 to-orange-500/10"
        : tone === "danger"
          ? "from-rose-500/15 to-red-600/10"
          : "from-primary/12 to-orange-600/10";

  return (
    <Card className="relative overflow-hidden rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm">
      <div
        className={`pointer-events-none absolute inset-0 bg-gradient-to-br opacity-70 ${ring}`}
      />
      <div className="relative flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            {label}
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-zinc-900">{value}</p>
          {hint ? <p className="mt-1 text-xs text-zinc-500">{hint}</p> : null}
        </div>
        {Icon ? (
          <div className="rounded-xl bg-white/80 p-2 shadow-inner ring-1 ring-zinc-100">
            <Icon className="h-5 w-5 text-primary" />
          </div>
        ) : null}
      </div>
    </Card>
  );
}
