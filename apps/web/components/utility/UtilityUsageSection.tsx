"use client";

import { Droplets, Trash2, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";

type UtilityType = "ELECTRICITY" | "WATER" | "WASTE";

/** Usage and money for one utility over the selected period (from the server). */
export type UtilityUsage = {
  type: UtilityType;
  /** KW for electricity, m³ for water, number of collections for waste. */
  quantity: number;
  quantityLabel: string;
  billed: number;
  collected: number;
  outstanding: number;
};

const USAGE_META: Record<
  UtilityType,
  { title: string; verb: string; icon: React.ElementType; tone: string; bar: string }
> = {
  ELECTRICITY: {
    title: "Electricity",
    verb: "used",
    icon: Zap,
    tone: "bg-amber-50 text-amber-600",
    bar: "bg-amber-500",
  },
  WATER: {
    title: "Water",
    verb: "used",
    icon: Droplets,
    tone: "bg-sky-50 text-sky-600",
    bar: "bg-sky-500",
  },
  WASTE: {
    title: "Waste management",
    verb: "",
    icon: Trash2,
    tone: "bg-emerald-50 text-emerald-600",
    bar: "bg-emerald-500",
  },
};

export function formatQuantity(u: Pick<UtilityUsage, "quantity" | "quantityLabel">) {
  const n = u.quantity.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${n} ${u.quantityLabel}`;
}

function UsageTile({ usage, periodLabel }: { usage: UtilityUsage; periodLabel: string }) {
  const meta = USAGE_META[usage.type];
  const Icon = meta.icon;
  const pct = usage.billed > 0 ? Math.min(100, Math.round((usage.collected / usage.billed) * 100)) : 0;

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {meta.title}
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl">
            {formatQuantity(usage)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {meta.verb ? `${meta.verb} · ` : ""}
            {periodLabel}
          </p>
        </div>
        <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", meta.tone)}>
          <Icon className="h-5 w-5" />
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Billed</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-slate-800">{formatMoney(usage.billed)}</dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Collected</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-emerald-700">{formatMoney(usage.collected)}</dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Outstanding</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-amber-700">{formatMoney(usage.outstanding)}</dd>
        </div>
      </dl>

      <div className="mt-3">
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className={cn("h-full rounded-full", meta.bar)} style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1 text-[11px] text-slate-500 tabular-nums">{pct}% collected</p>
      </div>
    </article>
  );
}

/** Totals per utility: electricity KW, water m³ and waste collections, with money billed and collected. */
export function UtilityUsageSection({
  usage,
  periodLabel,
}: {
  usage: UtilityUsage[];
  periodLabel: string;
}) {
  if (usage.length === 0) return null;
  return (
    <section>
      <div className="mb-3">
        <h2 className="text-base font-semibold text-slate-900">Usage &amp; collections</h2>
        <p className="text-xs text-slate-500">
          Consumption billed and money collected for each utility · {periodLabel}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {usage.map((u) => (
          <UsageTile key={u.type} usage={u} periodLabel={periodLabel} />
        ))}
      </div>
    </section>
  );
}
