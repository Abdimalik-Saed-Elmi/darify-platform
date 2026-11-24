"use client";

import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Boxes, Layers, Package } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { cn } from "@/lib/utils";
import {
  BusinessPage,
  EmptyState,
  KpiCard,
  KpiGrid,
  ReportHeaderBar,
  SkeletonRows,
  surface,
  tfootRow,
  th,
} from "@/components/business-kit";
import { formatMoney, isoDateOnly } from "../_components/types";
import { formatMoney as formatMoneyPrecise } from "@/lib/money";
import { DateInput } from "@/components/ui/date-input";

type StockKind = "SUPPLY" | "SHOP_PRODUCT";

/** Kinds offered in the filter. */
const KIND_OPTIONS: { value: StockKind | "ALL"; label: string }[] = [
  { value: "SUPPLY", label: "Supplies" },
  { value: "SHOP_PRODUCT", label: "Shop Products" },
  { value: "ALL", label: "Supplies and Shop Products" },
];

const KIND_LABEL: Record<StockKind, string> = { SUPPLY: "Supply", SHOP_PRODUCT: "Shop Product" };

type BatchRow = {
  batchId: string;
  source: "OPENING" | "STOCK_IN";
  receivedAt: string;
  expiresAt: string | null;
  supplierName: string | null;
  quantityLeft: number;
  costPerUnit: number;
  costMissing: boolean;
  value: number;
};

type ItemRow = {
  kind: StockKind;
  itemId: string;
  name: string;
  unitName: string | null;
  categoryName: string | null;
  quantity: number;
  value: number;
  costMissingQuantity: number;
  batches: BatchRow[];
};

type StockValuation = {
  asOf: string;
  items: ItemRow[];
  totals: {
    value: number;
    itemCount: number;
    batchCount: number;
    costMissingQuantity: number;
    byKind: Record<StockKind, number>;
  };
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

function costText(b: BatchRow) {
  if (b.costMissing) return "Cost missing";
  // Base-unit costs keep sub-cent precision (a box of 3 at $1 is $0.3333 each).
  const cents = Math.round(b.costPerUnit * 1e4) / 100;
  return formatMoneyPrecise(b.costPerUnit, undefined, { decimals: Number.isInteger(cents) ? 2 : 4 });
}

function downloadCsv(data: StockValuation) {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ["Kind", "Item", "Category", "Unit", "Batch", "Received", "Expires", "Supplier", "Qty left", "Cost per unit", "Value"].join(","),
  ];
  for (const i of data.items) {
    for (const b of i.batches) {
      lines.push(
        [
          KIND_LABEL[i.kind],
          i.name,
          i.categoryName,
          i.unitName,
          b.source === "OPENING" ? "Opening stock" : "Stock In",
          isoDateOnly(new Date(b.receivedAt)),
          b.expiresAt ? isoDateOnly(new Date(b.expiresAt)) : "",
          b.supplierName,
          b.quantityLeft,
          b.costMissing ? "" : b.costPerUnit,
          b.value,
        ]
          .map(esc)
          .join(","),
      );
    }
  }
  lines.push(["", "Total", "", "", "", "", "", "", "", "", data.totals.value].map(esc).join(","));
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `stock-valuation-${isoDateOnly(new Date(data.asOf))}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function StockValuationReportPage() {
  const today = isoDateOnly(new Date());
  const [draftAsOf, setDraftAsOf] = useState(today);
  const [draftKind, setDraftKind] = useState<string>("SUPPLY");
  const [asOf, setAsOf] = useState(today);
  const [kind, setKind] = useState<string>("SUPPLY");

  const queryString = useMemo(() => {
    const p = new URLSearchParams({ kind });
    if (asOf) p.set("asOf", asOf);
    return `?${p.toString()}`;
  }, [asOf, kind]);

  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ["reports", "stock-valuation", queryString],
    queryFn: async () => {
      const res = await apiFetch<StockValuation>(`/api/v1/admin/reports/stock-valuation${queryString}`);
      if (!res.success || !res.data) throw new Error(res.error || "Failed to load report");
      return res.data;
    },
  });

  return (
    <BusinessPage>
      <ReportHeaderBar
        icon={<Boxes />}
        title="Stock Valuation"
        description="What stock is worth as of a date, item by item and Stock Batch by Stock Batch (quantity left × batch cost)."
        onExport={data ? () => downloadCsv(data) : undefined}
        exportLabel="Export CSV"
      />

      <section className={cn(surface, "p-4 print:hidden")}>
        <form
          className="flex flex-wrap items-end gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setAsOf(draftAsOf);
            setKind(draftKind);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="sv-as-of" className="text-xs font-medium text-slate-600">
              As of
            </Label>
            <DateInput
              id="sv-as-of"
              value={draftAsOf}
              max={today}
              onChange={(e) => setDraftAsOf(e.target.value)}
              className="w-44"
            />
          </div>
          <div className="w-48 space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Stock</Label>
            <SearchableSelect
              value={draftKind}
              onValueChange={setDraftKind}
              options={KIND_OPTIONS}
              placeholder="Stock"
            />
          </div>
          <Button type="submit" disabled={isFetching}>
            {isFetching ? "Loading…" : "Apply"}
          </Button>
        </form>
      </section>

      {isLoading ? (
        <>
          <KpiGrid cols={3}>
            <KpiCard label="Stock value" value="" loading />
            <KpiCard label="Items in stock" value="" loading />
            <KpiCard label="Stock Batches" value="" loading />
          </KpiGrid>
          <section className={cn(surface, "overflow-hidden")}>
            <table className="w-full text-sm">
              <tbody aria-busy>
                <SkeletonRows rows={8} cols={7} />
              </tbody>
            </table>
          </section>
        </>
      ) : error ? (
        <p className="text-sm text-rose-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <KpiGrid cols={3}>
            <KpiCard
              label="Stock value"
              value={formatMoney(data.totals.value)}
              sub={`As of ${fmtDate(data.asOf)}`}
              icon={<Boxes />}
              tone="brand"
            />
            <KpiCard label="Items in stock" value={data.totals.itemCount} icon={<Package />} sub="with stock on this date" />
            <KpiCard label="Stock Batches" value={data.totals.batchCount} icon={<Layers />} sub="quantity left × batch cost" />
          </KpiGrid>

          {data.totals.costMissingQuantity > 0 ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Some opening batches have no cost yet, so their stock is not in the value. Set the batch
              cost on the item&apos;s page.
            </div>
          ) : null}

          <section className={cn(surface, "overflow-hidden")}>
            {data.items.length === 0 ? (
              <EmptyState icon={<Boxes />} title="No stock on hand" body="Nothing was in stock on this date. Try a later date or another kind." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-sm">
                  <thead>
                    <tr>
                      <th className={cn(th, "px-4")}>Item / batch</th>
                      <th className={cn(th, "px-4")}>Received</th>
                      <th className={cn(th, "px-4")}>Expires</th>
                      <th className={cn(th, "px-4")}>Supplier</th>
                      <th className={cn(th, "px-4 text-right")}>Qty left</th>
                      <th className={cn(th, "px-4 text-right")}>Cost per unit</th>
                      <th className={cn(th, "px-4 text-right")}>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => (
                      <Fragment key={`${item.kind}:${item.itemId}`}>
                        <tr className="border-t border-slate-200 bg-slate-50/50">
                          <td className="px-4 py-2.5" colSpan={4}>
                            <span className="font-semibold text-slate-900">{item.name}</span>
                            <span className="ml-2 text-xs text-slate-500">
                              {[item.kind === "SHOP_PRODUCT" ? KIND_LABEL[item.kind] : null, item.categoryName]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                            {item.quantity}
                            {item.unitName ? (
                              <span className="ml-1 font-sans text-xs font-normal text-slate-500">
                                {item.unitName}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-2.5" />
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                            {formatMoney(item.value)}
                          </td>
                        </tr>
                        {item.batches.map((b) => (
                          <tr key={b.batchId} className="border-t border-slate-100 text-slate-700 transition-colors hover:bg-slate-50/70">
                            <td className="py-2 pl-8 pr-4 text-slate-600">
                              {b.source === "OPENING" ? "Opening stock" : "Stock In"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2">{fmtDate(b.receivedAt)}</td>
                            <td className="whitespace-nowrap px-4 py-2">
                              {b.expiresAt ? fmtDate(b.expiresAt) : <span className="text-slate-400">—</span>}
                            </td>
                            <td className="px-4 py-2">{b.supplierName || <span className="text-slate-400">—</span>}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{b.quantityLeft}</td>
                            <td
                              className={`px-4 py-2 text-right tabular-nums ${b.costMissing ? "text-amber-700" : ""}`}
                            >
                              {costText(b)}
                            </td>
                            <td className="px-4 py-2 text-right tabular-nums">
                              {b.costMissing ? "—" : formatMoney(b.value)}
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className={cn(tfootRow, "border-t-2 border-slate-300")}>
                      <td className="px-4 py-3" colSpan={6}>
                        Total ({data.totals.itemCount} items, {data.totals.batchCount} batches)
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatMoney(data.totals.value)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </BusinessPage>
  );
}
