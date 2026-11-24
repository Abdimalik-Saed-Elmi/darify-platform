"use client";

import { Fragment } from "react";
import { Building2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { currencySymbol, formatMoney } from "@/lib/money";
import {
  formatReading,
  formatReadingDate,
  groupByBuilding,
  sumRows,
  tariffDecimals,
  type MeterReadingReport,
  type MeterReadingRow,
} from "./types";

const COLS = 9;

/** Blank on paper (room to write by hand), a faint dash on screen. */
function Blank() {
  return <span className="text-slate-300 print:hidden">—</span>;
}

function Cell({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <td
      className={cn(
        "border border-slate-200 px-2.5 py-2 text-center align-middle tabular-nums print:border-slate-400 print:px-1.5 print:py-[5px]",
        className,
      )}
    >
      {children}
    </td>
  );
}

function num(value: number | null, format: (n: number) => string) {
  return value == null ? <Blank /> : format(value);
}

function Row({ row, index }: { row: MeterReadingRow; index: number }) {
  const unread = row.currentReading == null;
  return (
    <tr
      className={cn(
        "transition-colors hover:bg-amber-50/60 print:hover:bg-transparent",
        index % 2 === 1 ? "bg-slate-50/80 print:bg-slate-100" : "bg-white",
      )}
      title={row.tenantName ? `Tenant: ${row.tenantName}` : "Vacant / no tenant"}
    >
      <Cell className="text-slate-600">{row.month}</Cell>
      <Cell className="text-slate-600">{row.category}</Cell>
      <Cell className="font-semibold text-slate-900">{row.unitNumber}</Cell>
      <Cell className="text-slate-600">{formatReadingDate(row.readingDate) || <Blank />}</Cell>
      <Cell className="text-slate-700">{num(row.previousReading, formatReading)}</Cell>
      <Cell className="text-slate-900">{num(row.currentReading, formatReading)}</Cell>
      <Cell
        className={cn(
          "font-semibold",
          unread ? "text-slate-400" : "text-slate-900",
        )}
      >
        {num(row.consumption, formatReading)}
      </Cell>
      <Cell className="text-slate-600">
        {num(row.tariff, (n) =>
          formatMoney(n, null, { symbol: false, decimals: tariffDecimals(n) }),
        )}
      </Cell>
      <Cell className="font-semibold text-slate-900">
        {num(row.charge, (n) => formatMoney(n, null, { symbol: false }))}
      </Cell>
    </tr>
  );
}

function TotalsRow({
  label,
  rows,
  grand,
}: {
  label: string;
  rows: MeterReadingRow[];
  grand?: { consumption: number; charge: number };
}) {
  const t = grand ?? sumRows(rows);
  return (
    <tr
      className={cn(
        "font-semibold",
        grand
          ? "bg-slate-900 text-white print:bg-slate-800"
          : "bg-slate-100 text-slate-800 print:bg-slate-200",
      )}
    >
      <td
        colSpan={6}
        className="border border-slate-300 px-3 py-2 text-right text-xs uppercase tracking-wider print:border-slate-400 print:py-[5px]"
      >
        {label}
      </td>
      <td className="border border-slate-300 px-2.5 py-2 text-center tabular-nums print:border-slate-400 print:py-[5px]">
        {formatReading(t.consumption)}
      </td>
      <td className="border border-slate-300 print:border-slate-400" />
      <td className="border border-slate-300 px-2.5 py-2 text-center tabular-nums print:border-slate-400 print:py-[5px]">
        {formatMoney(t.charge, null, { symbol: false })}
      </td>
    </tr>
  );
}

export function MeterReadingSheet({
  report,
  grouped,
}: {
  report: MeterReadingReport;
  /** Show building sub-headers and subtotals (the "All buildings" view). */
  grouped: boolean;
}) {
  const u = report.unitLabel;
  const sym = currencySymbol();
  const groups = grouped
    ? groupByBuilding(report.rows)
    : [{ buildingName: "", rows: report.rows }];
  const showGroups = grouped && groups.length > 1;

  const headers = [
    "Month",
    "Category",
    "Unit / Equipment",
    "Reading Date",
    `Previous Reading (${u})`,
    `Current Reading (${u})`,
    `Consumption (${u})`,
    `Tariff (${sym}/${u})`,
    `Charge (${sym})`,
  ];

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
      <table className="meter-sheet w-full min-w-[980px] border-collapse text-[13px] print:min-w-0 print:text-[9.5pt]">
        <thead>
          <tr>
            {headers.map((h) => (
              <th
                key={h}
                scope="col"
                className="border border-slate-700 bg-slate-800 px-2.5 py-2.5 text-center align-middle text-[11px] font-semibold uppercase leading-tight tracking-wide text-white print:px-1.5 print:py-1.5 print:text-[8pt]"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.buildingName || "all"}>
              {showGroups && (
                <tr className="break-after-avoid">
                  <td
                    colSpan={COLS}
                    className="border border-slate-300 bg-linear-to-r from-slate-100 to-white px-3 py-2 print:border-slate-400 print:bg-slate-200 print:py-1"
                  >
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 print:text-[9.5pt]">
                      <Building2 className="h-4 w-4 text-slate-500 print:hidden" />
                      {g.buildingName}
                      <span className="text-xs font-normal text-slate-500">
                        {sumRows(g.rows).read}/{g.rows.length} read
                      </span>
                    </span>
                  </td>
                </tr>
              )}
              {g.rows.map((row, i) => (
                <Row key={`${row.buildingName}-${row.unitNumber}`} row={row} index={i} />
              ))}
              {showGroups && (
                <TotalsRow label={`${g.buildingName} subtotal`} rows={g.rows} />
              )}
            </Fragment>
          ))}
          {/* In tbody, not tfoot: browsers repeat tfoot on every printed page. */}
          <TotalsRow label="Total" rows={report.rows} grand={report.totals} />
        </tbody>
      </table>
    </div>
  );
}
