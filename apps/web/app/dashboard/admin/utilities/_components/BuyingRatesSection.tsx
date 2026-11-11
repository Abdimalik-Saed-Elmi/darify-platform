"use client";

import { AlertTriangle, ArrowDownRight, ArrowUpRight, TrendingUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SupplierSelect } from "@/app/dashboard/admin/_components/SupplierSelect";
import { formatMoney } from "@/lib/money";
import { formatRate, utilityMargin } from "@/lib/utility-margin";
import { cn } from "@/lib/utils";
import type { UtilityType } from "./types";

const inputCls =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900 tabular-nums";

/**
 * In-house Utility Providers only: the Supplier it is bought from, the buying
 * rate next to the selling rate, and the margin between them (warns when
 * Tenants are charged less than the Supplier charges).
 */
export function BuyingRatesSection({
  type,
  unitLabel,
  supplierId,
  onSupplierId,
  buyingRate,
  onBuyingRate,
  sellingRate,
  onSellingRate,
}: {
  type: UtilityType;
  unitLabel: string;
  supplierId: string;
  onSupplierId: (v: string) => void;
  buyingRate: string;
  onBuyingRate: (v: string) => void;
  sellingRate: string;
  onSellingRate: (v: string) => void;
}) {
  const waste = type === "WASTE";
  const per = waste ? "per period" : `per ${unitLabel || "unit"}`;
  const margin = utilityMargin(sellingRate, buyingRate);
  const fmt = (n: number) => (waste ? formatMoney(n) : formatRate(n));

  return (
    <div className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor="uc-supplier" className="text-sm font-medium text-slate-700">
            Buy from
          </Label>
          <div className="mt-1.5">
            <SupplierSelect id="uc-supplier" value={supplierId} onValueChange={onSupplierId} className="h-10 border-slate-200" />
          </div>
          <p className="mt-1 text-xs text-slate-500">The Supplier that bills the Company, e.g. BECO or Mogadishu Water.</p>
        </div>

        <RateInput
          id="uc-buying"
          label="Buying rate"
          icon={<ArrowDownRight className="h-3.5 w-3.5 text-rose-500" />}
          value={buyingRate}
          onChange={onBuyingRate}
          suffix={waste ? "per Building / period" : per}
          hint={waste ? "What the Supplier charges for one Building each period" : "What the Supplier charges the Company"}
        />
        <RateInput
          id="uc-selling"
          label="Selling rate"
          icon={<ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" />}
          value={sellingRate}
          onChange={onSellingRate}
          suffix={waste ? "per Unit / period" : per}
          hint={waste ? "The flat fee each Tenant pays per period" : "What Tenants pay"}
        />
      </div>

      <div
        className={cn(
          "flex items-start gap-3 rounded-lg border px-4 py-3 transition-colors",
          !margin
            ? "border-dashed border-slate-200 bg-slate-50/60"
            : margin.sellingBelowBuying
              ? "border-rose-200 bg-rose-50"
              : "border-emerald-200 bg-emerald-50/70",
        )}
        role={margin?.sellingBelowBuying ? "alert" : undefined}
      >
        <span
          className={cn(
            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md",
            !margin ? "bg-white text-slate-400" : margin.sellingBelowBuying ? "bg-white text-rose-600" : "bg-white text-emerald-600",
          )}
        >
          {margin?.sellingBelowBuying ? <AlertTriangle className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
        </span>
        <div className="min-w-0 text-sm">
          {!margin ? (
            <p className="text-slate-500">Enter both rates to see the profit {per}.</p>
          ) : margin.sellingBelowBuying ? (
            <>
              <p className="font-semibold text-rose-800">
                Selling below cost: {fmt(Math.abs(margin.margin))} {per} lost
                {margin.marginPct !== null ? ` (${margin.marginPct}%)` : ""}
              </p>
              <p className="mt-0.5 text-rose-700">Tenants pay less than the Supplier charges. Raise the selling rate or check the buying rate.</p>
            </>
          ) : (
            <>
              <p className="font-semibold text-emerald-800">
                Profit: {fmt(margin.margin)} {per}
                {margin.marginPct !== null ? ` (${Math.round(margin.marginPct)}%)` : ""}
              </p>
              <p className="mt-0.5 text-emerald-700">
                {waste
                  ? "Per Unit fee against the per-Building cost: the report shows the real profit per Building."
                  : "Before meter losses: the Service Profit report shows what was bought but not billed."}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function RateInput({
  id,
  label,
  icon,
  value,
  onChange,
  suffix,
  hint,
}: {
  id: string;
  label: string;
  icon: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  suffix: string;
  hint: string;
}) {
  return (
    <div>
      <Label htmlFor={id} className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
        {icon}
        {label}
      </Label>
      <div className="relative mt-1.5">
        <Input
          id={id}
          type="number"
          min="0"
          step="any"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="0.00"
          className={cn(inputCls, "pr-36")}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 truncate text-xs text-slate-400">
          {suffix}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

/** Read-only buying / selling / profit summary for an in-house provider's detail page. */
export function RatesSummary({
  type,
  unitLabel,
  supplierName,
  buyingRate,
  sellingRate,
}: {
  type: UtilityType;
  unitLabel: string | null | undefined;
  supplierName: string | null | undefined;
  buyingRate: number | null | undefined;
  sellingRate: number | null | undefined;
}) {
  const waste = type === "WASTE";
  const unit = unitLabel || (type === "WATER" ? "m³" : "kWh");
  const fmt = (n: number) => (waste ? formatMoney(n) : formatRate(n));
  const margin = utilityMargin(sellingRate, buyingRate);
  const rows: [string, React.ReactNode, string?][] = [
    ["Buy from", supplierName || <span className="text-slate-400">Not set</span>],
    [
      "Buying rate",
      buyingRate != null ? `${fmt(buyingRate)} ${waste ? "per Building / period" : `per ${unit}`}` : <span className="text-slate-400">Not set</span>,
    ],
    [
      "Selling rate",
      sellingRate != null ? `${fmt(sellingRate)} ${waste ? "per Unit / period" : `per ${unit}`}` : <span className="text-slate-400">Not set</span>,
    ],
  ];
  return (
    <dl className="space-y-0">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between gap-4 border-b border-slate-100 py-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{k}</dt>
          <dd className="text-sm font-medium tabular-nums text-slate-900">{v}</dd>
        </div>
      ))}
      <div className="flex items-center justify-between gap-4 py-3">
        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Profit</dt>
        <dd
          className={cn(
            "inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums",
            !margin ? "text-slate-400" : margin.sellingBelowBuying ? "text-rose-700" : "text-emerald-700",
          )}
        >
          {!margin ? (
            "—"
          ) : (
            <>
              {margin.sellingBelowBuying ? <AlertTriangle className="h-3.5 w-3.5" /> : null}
              {margin.sellingBelowBuying ? "−" : ""}
              {fmt(Math.abs(margin.margin))} {waste ? "per period" : `per ${unit}`}
              {margin.marginPct !== null ? ` (${Math.round(margin.marginPct)}%)` : ""}
              {margin.sellingBelowBuying ? " · selling below cost" : ""}
            </>
          )}
        </dd>
      </div>
    </dl>
  );
}
