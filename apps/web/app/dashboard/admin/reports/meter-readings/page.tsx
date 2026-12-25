"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Droplets,
  FileSpreadsheet,
  Gauge,
  Loader2,
  Printer,
  Zap,
} from "lucide-react";
import Link from "@/lib/portal-link";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";
import { PrintedAt } from "@/components/print/PrintedAt";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
import { Label } from "@/components/ui/label";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { ReportLayout } from "../_components/ReportLayout";
import { BuildingFilter } from "../_components/BuildingFilter";
import { useReportBuildings } from "../_components/useReportQuery";
import { MeterReadingSheet } from "./_components/MeterReadingSheet";
import { exportMeterReadingsToExcel } from "./_components/exportMeterReadingsExcel";
import {
  currentMonth,
  formatReading,
  METER_TYPE_LABEL,
  shiftMonth,
  tariffDecimals,
  type MeterReadingReport,
  type MeterUtilityType,
} from "./_components/types";

const TYPE_STYLE: Record<
  MeterUtilityType,
  { icon: typeof Zap; active: string; chip: string; bar: string }
> = {
  ELECTRICITY: {
    icon: Zap,
    active: "bg-amber-500 text-white shadow-sm shadow-amber-500/30",
    chip: "bg-amber-100 text-amber-700",
    bar: "bg-amber-500",
  },
  WATER: {
    icon: Droplets,
    active: "bg-sky-500 text-white shadow-sm shadow-sky-500/30",
    chip: "bg-sky-100 text-sky-700",
    bar: "bg-sky-500",
  },
};

/** A4 landscape with page numbers; overrides the app's portrait default while mounted. */
const PRINT_CSS = `
@media print {
  @page {
    size: A4 landscape;
    margin: 9mm 8mm 11mm 8mm;
    @bottom-right {
      content: "Page " counter(page) " of " counter(pages);
      font-size: 8pt;
      color: #64748b;
    }
  }
  body:has([data-print-root]) [data-print-root].meter-print {
    break-inside: auto;
    page-break-inside: auto;
  }
  .meter-sheet thead { display: table-header-group; }
  .meter-sheet tr { break-inside: avoid; page-break-inside: avoid; }
}
`;

function SummaryTile({
  label,
  value,
  sub,
  children,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm print:rounded-none print:border-slate-400 print:px-3 print:py-1.5 print:shadow-none">
      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 print:text-[7.5pt]">
        {label}
      </p>
      <p className="mt-1 text-xl font-bold tabular-nums text-slate-900 print:mt-0 print:text-[11pt]">
        {value}
      </p>
      {sub ? <p className="text-xs text-slate-500 print:text-[7.5pt]">{sub}</p> : null}
      {children}
    </div>
  );
}

export default function MeterReadingsReportPage() {
  const [type, setType] = useState<MeterUtilityType>("ELECTRICITY");
  const [month, setMonth] = useState(currentMonth);
  const [buildingId, setBuildingId] = useState("");
  const [exporting, setExporting] = useState(false);
  const { companyName, logoUrl } = useCompanyBranding();
  const { data: buildingOptions = [], isLoading: buildingsLoading } = useReportBuildings();
  const buildings = useMemo(
    () => buildingOptions.map((b) => ({ id: b.id, name: b.label })),
    [buildingOptions],
  );
  const buildingLabel =
    buildings.find((b) => b.id === buildingId)?.name ?? "All buildings";

  const { data: report, isLoading, isFetching, error } = useQuery({
    queryKey: ["reports", "meter-readings", type, month, buildingId],
    enabled: /^\d{4}-\d{2}$/.test(month),
    queryFn: async () => {
      const params = new URLSearchParams({ type, month });
      if (buildingId) params.set("buildingId", buildingId);
      const res = await apiFetch<MeterReadingReport>(
        `/api/v1/admin/financial/utility-charges/report?${params.toString()}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Could not load report");
      return res.data;
    },
  });

  const style = TYPE_STYLE[type];
  const TypeIcon = style.icon;
  const typeLabel = METER_TYPE_LABEL[type];
  const readPct = report?.totals.totalUnits
    ? Math.round((report.totals.readUnits / report.totals.totalUnits) * 100)
    : 0;

  const handleExport = async () => {
    if (!report || report.rows.length === 0) return;
    setExporting(true);
    try {
      await exportMeterReadingsToExcel({ report, companyName, buildingLabel });
      adminToast({
        title: "Export complete",
        description: `${report.rows.length} unit(s) exported to Excel.`,
      });
    } catch (e) {
      adminToast({
        title: "Export failed",
        description: e instanceof Error ? e.message : "Could not export file.",
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <ReportLayout>
      <style>{PRINT_CSS}</style>

      {/* Screen header */}
      <header className="print:hidden flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-4">
          <div
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl shadow-sm transition-colors",
              style.chip,
            )}
          >
            <Gauge className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Meter Reading Report
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              Monthly electricity and water meter sheet for every unit, in unit order —
              print it blank to collect readings, or export the priced sheet to Excel.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="border-slate-200 bg-white"
            disabled={!report}
            onClick={() => window.print()}
          >
            <Printer className="mr-2 h-4 w-4" />
            Print
          </Button>
          <Button
            type="button"
            className="bg-slate-900 text-white hover:bg-slate-800"
            disabled={!report || report.rows.length === 0 || exporting}
            onClick={() => void handleExport()}
          >
            {exporting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="mr-2 h-4 w-4" />
            )}
            {exporting ? "Exporting…" : "Export Excel"}
          </Button>
          <Button asChild variant="outline" className="border-slate-200 bg-white">
            <Link href="/dashboard/admin/financial/utility-charges">
              <ClipboardList className="mr-2 h-4 w-4" />
              Service bills
            </Link>
          </Button>
          <Button asChild variant="ghost" className="text-slate-600">
            <Link href="/dashboard/admin/reports">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Reports
            </Link>
          </Button>
        </div>
      </header>

      {/* Filters */}
      <section className="print:hidden flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:flex-wrap md:items-end">
        <div className="space-y-1">
          <Label className="text-xs uppercase tracking-wide text-zinc-500">Service</Label>
          <div className="flex h-10 items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(Object.keys(TYPE_STYLE) as MeterUtilityType[]).map((t) => {
              const Icon = TYPE_STYLE[t].icon;
              const active = t === type;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-all",
                    active ? TYPE_STYLE[t].active : "text-slate-600 hover:bg-white hover:text-slate-900",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {METER_TYPE_LABEL[t]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs uppercase tracking-wide text-zinc-500">
            Month
          </Label>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-10 w-10 border-zinc-200"
              aria-label="Previous month"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <MonthPicker
              aria-label="Month"
              value={month}
              onChange={setMonth}
              className="h-10 w-[180px] rounded-lg border-zinc-200"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-10 w-10 border-zinc-200"
              aria-label="Next month"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <BuildingFilter
          buildings={buildings}
          value={buildingId}
          onChange={setBuildingId}
          disabled={buildingsLoading}
        />

        {isFetching && !isLoading ? (
          <span className="inline-flex h-10 items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Updating…
          </span>
        ) : null}
      </section>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 print:hidden">
          {(error as Error).message}
        </div>
      ) : isLoading || !report ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 print:hidden">
          <DataTableSkeleton />
        </div>
      ) : (
        <div data-print-root className="meter-print space-y-4 print:space-y-2 print:text-slate-900">
          {/* Print header */}
          <div className="hidden print:flex print:items-center print:justify-between print:border-b-2 print:border-slate-800 print:pb-2">
            <div className="flex items-center gap-3">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUrl} alt="" className="h-10 w-10 object-contain" />
              ) : null}
              <div>
                <p className="text-[13pt] font-bold leading-tight">{companyName}</p>
                <p className="text-[8pt] text-slate-600">{buildingLabel}</p>
              </div>
            </div>
            <div className="text-center">
              <p className="text-[14pt] font-bold uppercase tracking-wide">
                {typeLabel} Meter Reading Sheet
              </p>
              <p className="text-[9pt] text-slate-600">
                Unit of measure: {report.unitLabel}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[13pt] font-bold">{report.monthLabel}</p>
              <p className="text-[7.5pt] text-slate-500">
                <PrintedAt dateOnly />
              </p>
            </div>
          </div>

          {/* Summary strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4 print:gap-0">
            <SummaryTile
              label="Units read"
              value={
                <>
                  {report.totals.readUnits}
                  <span className="text-base font-medium text-slate-400">
                    {" "}/ {report.totals.totalUnits}
                  </span>
                </>
              }
            >
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 print:hidden">
                <div
                  className={cn("h-full rounded-full transition-all", style.bar)}
                  style={{ width: `${readPct}%` }}
                />
              </div>
            </SummaryTile>
            <SummaryTile
              label="Total consumption"
              value={`${formatReading(report.totals.consumption) || "0"} ${report.unitLabel}`}
              sub={
                <span className="inline-flex items-center gap-1">
                  <TypeIcon className="h-3 w-3 print:hidden" /> {typeLabel} · {report.monthLabel}
                </span>
              }
            />
            <SummaryTile label="Total charge" value={formatMoney(report.totals.charge)} />
            <SummaryTile
              label="Tariff"
              value={
                report.currentTariff != null
                  ? `${formatMoney(report.currentTariff, null, {
                      decimals: tariffDecimals(report.currentTariff),
                    })} / ${report.unitLabel}`
                  : "—"
              }
              sub="Current in-house rate"
            />
          </div>

          {report.rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
              <div className={cn("mb-4 flex h-12 w-12 items-center justify-center rounded-full", style.chip)}>
                <TypeIcon className="h-6 w-6" />
              </div>
              <h2 className="text-sm font-medium text-slate-900">No units to show</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                {buildingId
                  ? "This building has no units yet."
                  : "Add buildings and units to produce a meter sheet."}
              </p>
            </div>
          ) : (
            <MeterReadingSheet report={report} grouped={!buildingId} />
          )}

          {/* Sign-off block, paper only */}
          <div className="hidden print:mt-6 print:grid print:grid-cols-3 print:gap-10 print:text-[8.5pt]">
            {["Read by", "Checked by", "Approved by"].map((l) => (
              <div key={l}>
                <div className="h-8 border-b border-slate-500" />
                <p className="mt-1 text-slate-600">{l} · Signature &amp; date</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </ReportLayout>
  );
}
