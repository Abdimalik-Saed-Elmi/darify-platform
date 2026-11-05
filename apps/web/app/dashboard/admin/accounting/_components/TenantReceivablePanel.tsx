"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { ArrowDown, ArrowUp, ArrowUpRight, Download, Users } from "lucide-react";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, fieldCls, num, SearchField, Segmented, SkeletonBar, StatusPill, StatTile, surface, td, th, tr } from "@/components/business-kit";
import { accountingGet } from "./accounting-api";
import { SplitProblemsAlert } from "./SplitProblemsAlert";

const money = (n: number) => formatMoney(n);

type Charges = { RENT: number; SECURITY_DEPOSIT: number; WATER: number; ELECTRICITY: number; WASTE: number };
type Row = {
  tenantId: string;
  tenant: string;
  phone: string | null;
  units: { id: string; label: string; buildingId: string | null; building: string | null }[];
  owed: Charges & { total: number };
  openInvoices: number;
  oldestDue: string | null;
  daysOverdue: number;
  aging: { current: number; d1_30: number; d31_60: number; d60plus: number };
};

const CHARGES: { key: keyof Charges; label: string; short: string }[] = [
  { key: "RENT", label: "Rent", short: "Rent" },
  { key: "SECURITY_DEPOSIT", label: "Security deposit", short: "Deposit" },
  { key: "WATER", label: "Water", short: "Water" },
  { key: "ELECTRICITY", label: "Electricity", short: "Electricity" },
  { key: "WASTE", label: "Waste", short: "Waste" },
];
type ChargeFilter = "ALL" | keyof Charges;
type SortKey = "tenant" | keyof Charges | "total" | "daysOverdue";

const AGING = [
  { key: "current", label: "Not due yet", cls: "bg-emerald-500" },
  { key: "d1_30", label: "1–30 days", cls: "bg-amber-400" },
  { key: "d31_60", label: "31–60 days", cls: "bg-orange-500" },
  { key: "d60plus", label: "Over 60 days", cls: "bg-rose-600" },
] as const;

const sumBy = (rows: Row[], pick: (r: Row) => number) => Math.round(rows.reduce((s, r) => s + pick(r) * 100, 0)) / 100;

/**
 * Tenant Receivable, Tenant by Tenant: what each one owes for rent, Security
 * Deposit, water, electricity and waste, how overdue it is, and the totals —
 * with search, building, charge and overdue filters, sorting and CSV export.
 */
export function TenantReceivablePanel() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["accounting", "tenant-receivable"],
    queryFn: () => accountingGet<Row[]>("/tenant-receivable"),
  });
  const [search, setSearch] = useState("");
  const [building, setBuilding] = useState("all");
  const [charge, setCharge] = useState<ChargeFilter>("ALL");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "total", dir: "desc" });

  const all = data ?? [];
  const buildings = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of all) for (const u of r.units) if (u.buildingId && u.building) m.set(u.buildingId, u.building);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out = all.filter(
      (r) =>
        (!q || r.tenant.toLowerCase().includes(q) || r.phone?.includes(q) || r.units.some((u) => u.label.toLowerCase().includes(q))) &&
        (building === "all" || r.units.some((u) => u.buildingId === building)) &&
        (charge === "ALL" || r.owed[charge] > 0) &&
        (!overdueOnly || r.daysOverdue > 0),
    );
    const val = (r: Row) => (sort.key === "tenant" ? r.tenant.toLowerCase() : sort.key === "total" ? r.owed.total : sort.key === "daysOverdue" ? r.daysOverdue : r.owed[sort.key]);
    return out.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number);
      return sort.dir === "asc" ? c : -c;
    });
  }, [all, search, building, charge, overdueOnly, sort]);

  const totals = {
    total: sumBy(rows, (r) => r.owed.total),
    ...Object.fromEntries(CHARGES.map((c) => [c.key, sumBy(rows, (r) => r.owed[c.key])])),
  } as Charges & { total: number };
  const aging = Object.fromEntries(AGING.map((a) => [a.key, sumBy(rows, (r) => r.aging[a.key])])) as Row["aging"];
  const utilities = Math.round((totals.WATER + totals.ELECTRICITY + totals.WASTE) * 100) / 100;
  const filtered = rows.length !== all.length;

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "tenant" ? "asc" : "desc" }));

  const exportCsv = () => {
    const head = ["Tenant", "Phone", "Units", ...CHARGES.map((c) => c.label), "Total owed", "Open invoices", "Oldest due", "Days overdue"];
    const lines = rows.map((r) => [
      r.tenant,
      r.phone ?? "",
      r.units.map((u) => `${u.label}${u.building ? ` (${u.building})` : ""}`).join("; "),
      ...CHARGES.map((c) => r.owed[c.key].toFixed(2)),
      r.owed.total.toFixed(2),
      String(r.openInvoices),
      r.oldestDue ? r.oldestDue.slice(0, 10) : "",
      String(r.daysOverdue),
    ]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `tenant-receivable-${new Date().toISOString().slice(0, 10)}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  if (error) {
    return <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error instanceof Error ? error.message : "Could not load"}</p>;
  }

  const SortTh = ({ k, children, right }: { k: SortKey; children: React.ReactNode; right?: boolean }) => (
    <th className={cn(th, right && "text-right", charge !== "ALL" && charge === k && "text-primary")}>
      <button type="button" onClick={() => toggleSort(k)} className={cn("inline-flex items-center gap-1 uppercase hover:text-slate-900", right && "flex-row-reverse")}>
        {children}
        {sort.key === k ? sort.dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : null}
      </button>
    </th>
  );

  return (
    <div className="space-y-4">
      <SplitProblemsAlert />
      {/* Totals by charge */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label={filtered ? "Owed (filtered)" : "Total owed"} value={money(totals.total)} sub={`${rows.length} tenant${rows.length === 1 ? "" : "s"}`} loading={isLoading} />
        {CHARGES.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setCharge(charge === c.key ? "ALL" : c.key)}
            className={cn("rounded-lg text-left transition-shadow", charge === c.key && "ring-2 ring-primary/50")}
            aria-pressed={charge === c.key}
          >
            <StatTile label={c.label} value={money(totals[c.key])} sub={c.key === "ELECTRICITY" || c.key === "WATER" || c.key === "WASTE" ? "utility" : undefined} loading={isLoading} />
          </button>
        ))}
      </div>

      {/* Aging */}
      <div className={cn(surface, "space-y-2.5 p-4")}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-semibold text-slate-900">How old is it?</p>
          <p className="text-xs text-slate-500">
            Utilities {money(utilities)} · Rent {money(totals.RENT)} · Deposits {money(totals.SECURITY_DEPOSIT)}
          </p>
        </div>
        {isLoading ? (
          <SkeletonBar className="h-2.5 w-full" />
        ) : (
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            {AGING.map((a) =>
              aging[a.key] > 0 ? <div key={a.key} className={a.cls} style={{ width: `${(aging[a.key] / (totals.total || 1)) * 100}%` }} title={`${a.label}: ${money(aging[a.key])}`} /> : null,
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
          {AGING.map((a) => (
            <div key={a.key} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-slate-500">
                <span className={cn("h-2 w-2 rounded-full", a.cls)} /> {a.label}
              </span>
              <span className="font-medium tabular-nums text-slate-900">{money(aging[a.key])}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:flex-wrap lg:items-center">
        <SearchField value={search} onChange={setSearch} placeholder="Search tenant, phone or unit…" className="lg:w-64" />
        {buildings.length > 1 ? (
          <Select value={building} onValueChange={setBuilding}>
            <SelectTrigger className={cn(fieldCls, "h-9 w-full lg:w-48")} aria-label="Building">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All buildings</SelectItem>
              {buildings.map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <Segmented<ChargeFilter>
          value={charge}
          onChange={setCharge}
          ariaLabel="Owing for"
          options={[{ value: "ALL", label: "All charges" }, ...CHARGES.map((c) => ({ value: c.key as ChargeFilter, label: c.short, count: all.filter((r) => r.owed[c.key] > 0).length }))]}
        />
        <label className="flex cursor-pointer select-none items-center gap-2 text-xs font-medium text-slate-600">
          <Switch checked={overdueOnly} onCheckedChange={setOverdueOnly} aria-label="Overdue only" />
          Overdue only
        </label>
        <Button variant="outline" size="sm" className="h-9 border-slate-300 bg-white lg:ml-auto" onClick={exportCsv} disabled={!rows.length}>
          <Download className="h-3.5 w-3.5" /> Export CSV
        </Button>
      </div>

      {/* Table: tenant (with units), what each is owed for, total, overdue */}
      <div className={cn(surface, "overflow-hidden")}>
        <div className="scroll-nice max-h-[560px] overflow-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <SortTh k="tenant">Tenant · Unit</SortTh>
                <th className={th}>Owed for</th>
                <SortTh k="total" right>
                  Total owed
                </SortTh>
                <SortTh k="daysOverdue" right>
                  Overdue
                </SortTh>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: 6 }, (_, i) => (
                  <tr key={i}>
                    {Array.from({ length: 4 }, (__, j) => (
                      <td key={j} className={td}>
                        <SkeletonBar className={cn("h-4", j < 2 ? "w-40" : "ml-auto w-16")} />
                      </td>
                    ))}
                  </tr>
                ))
              ) : !rows.length ? (
                <tr>
                  <td colSpan={4}>
                    <EmptyState icon={<Users />} title={all.length ? "No tenant matches" : "No tenant owes anything"} body={all.length ? "Try another search or filter." : "Every invoice is paid."} />
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.tenantId} className={tr}>
                    <td className={cn(td, "min-w-[220px]")}>
                      <Link href={`/dashboard/admin/tenants/${r.tenantId}`} className="group inline-flex items-center gap-1 font-medium text-slate-900 hover:text-primary">
                        <span className="truncate">{r.tenant}</span>
                        <ArrowUpRight className="h-3 w-3 shrink-0 text-slate-300 group-hover:text-primary" />
                      </Link>
                      <span className="block truncate text-xs text-slate-500">
                        {r.units.map((u) => `${u.label}${u.building ? ` · ${u.building}` : ""}`).join(", ")}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {r.phone ?? "No phone"} · {r.openInvoices} open invoice{r.openInvoices === 1 ? "" : "s"}
                      </span>
                    </td>
                    <td className={td}>
                      <div className="flex flex-wrap gap-1.5">
                        {CHARGES.filter((c) => r.owed[c.key] > 0).map((c) => (
                          <span
                            key={c.key}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs ring-1 ring-inset",
                              CHIP[c.key],
                              charge === c.key && "ring-2",
                            )}
                          >
                            <span className="opacity-75">{c.short}</span>
                            <b className="font-semibold tabular-nums">{money(r.owed[c.key])}</b>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className={cn(td, num, "whitespace-nowrap text-[15px] font-semibold text-slate-900")}>{money(r.owed.total)}</td>
                    <td className={cn(td, "text-right")}>
                      {r.daysOverdue > 0 ? (
                        <StatusPill tone={r.daysOverdue > 60 ? "danger" : r.daysOverdue > 30 ? "warning" : "neutral"}>{r.daysOverdue} days</StatusPill>
                      ) : (
                        <StatusPill tone="success">Not due</StatusPill>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {rows.length ? (
              <tfoot>
                <tr className="sticky bottom-0 bg-slate-50/95 backdrop-blur">
                  <td className={cn(td, "border-t border-slate-200 font-semibold text-slate-900")}>
                    Total{filtered ? " (filtered)" : ""} · {rows.length} tenant{rows.length === 1 ? "" : "s"}
                  </td>
                  <td className={cn(td, "border-t border-slate-200")}>
                    <div className="flex flex-wrap gap-1.5">
                      {CHARGES.filter((c) => totals[c.key] > 0).map((c) => (
                        <span key={c.key} className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs ring-1 ring-inset", CHIP[c.key])}>
                          <span className="opacity-75">{c.short}</span>
                          <b className="font-semibold tabular-nums">{money(totals[c.key])}</b>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className={cn(td, num, "whitespace-nowrap border-t border-slate-200 text-[15px] font-semibold text-slate-900")}>{money(totals.total)}</td>
                  <td className={cn(td, "border-t border-slate-200")} />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </div>
    </div>
  );
}

/** One quiet colour per charge, so the eye finds a charge across rows. */
const CHIP: Record<keyof Charges, string> = {
  RENT: "bg-slate-50 text-slate-700 ring-slate-200",
  SECURITY_DEPOSIT: "bg-violet-50 text-violet-700 ring-violet-200",
  WATER: "bg-sky-50 text-sky-700 ring-sky-200",
  ELECTRICITY: "bg-amber-50 text-amber-800 ring-amber-200",
  WASTE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};
