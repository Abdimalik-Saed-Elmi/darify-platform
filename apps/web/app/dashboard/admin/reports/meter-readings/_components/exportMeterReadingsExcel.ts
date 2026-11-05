import type { Borders, Fill, Workbook as ExcelWorkbook, Worksheet } from "exceljs";
import { currencySymbol } from "@/lib/money";
import {
  groupByBuilding,
  METER_TYPE_LABEL,
  sumRows,
  type MeterReadingReport,
  type MeterReadingRow,
} from "./types";

/** yyyy-mm-dd → Excel date (UTC midnight, so no timezone shift in the cell). */
function excelDate(iso: string | null): Date | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

/** "2026-09" → 1-Sep-2026 shown as "Sep-2026". */
function monthDate(month: string): Date | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) : null;
}

const THIN = { style: "thin" as const, color: { argb: "FF808080" } };
const GRID: Partial<Borders> = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const HEADER_FILL: Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9E1F2" } };
const ZEBRA_FILL: Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } };
const TOTAL_FILL: Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE7E6E6" } };
const FONT = "Calibri";

/** Whole numbers show without a trailing dot; fractions keep up to two places. */
const flexibleFormat = (n: number | null) => (n != null && !Number.isInteger(n) ? "0.##" : "0");

/** Excel sheet names: ≤31 chars, no []:*?/\ and unique within the workbook. */
function sheetName(raw: string, used: Set<string>): string {
  const base = (raw.replace(/[[\]:*?/\\]/g, " ").trim() || "Sheet").slice(0, 31);
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) {
    const suffix = ` (${i})`;
    name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(name.toLowerCase());
  return name;
}

function fillSheet(
  ws: Worksheet,
  rows: MeterReadingRow[],
  report: MeterReadingReport,
  sym: string,
) {
  const u = report.unitLabel;
  const headers = [
    "Month",
    "Category",
    "Unit / Equipment",
    "Meter Serial No.",
    "Reading Date",
    `Previous Reading (${u})`,
    `Current Reading (${u})`,
    `Consumption (${u})`,
    `Tariff (${sym}/${u})`,
    `Charge (${sym})`,
  ];
  ws.columns = [
    { width: 11 },
    { width: 13 },
    { width: 17 },
    { width: 18 },
    { width: 14 },
    { width: 17 },
    { width: 17 },
    { width: 16 },
    { width: 13 },
    { width: 13 },
  ];

  const header = ws.addRow(headers);
  header.height = 32;
  header.eachCell((cell) => {
    cell.font = { name: FONT, size: 11, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = GRID;
    cell.fill = HEADER_FILL;
  });

  const month = monthDate(report.month);
  rows.forEach((r, i) => {
    const row = ws.addRow([
      month ?? report.monthLabel,
      r.category,
      r.unitNumber,
      r.meterSerial ?? "",
      excelDate(r.readingDate),
      r.previousReading,
      r.currentReading,
      r.consumption,
      r.tariff,
      r.charge,
    ]);
    const formats: Record<number, string> = {
      1: "mmm-yyyy",
      5: "d-mmm-yyyy",
      6: flexibleFormat(r.previousReading),
      7: flexibleFormat(r.currentReading),
      8: flexibleFormat(r.consumption),
      9: "0.00##",
      10: "#,##0.00",
    };
    for (let c = 1; c <= headers.length; c++) {
      const cell = row.getCell(c);
      cell.font = { name: FONT, size: 11 };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = GRID;
      if (formats[c]) cell.numFmt = formats[c];
      if (i % 2 === 1) cell.fill = ZEBRA_FILL;
    }
  });

  const sums = sumRows(rows);
  const total = ws.addRow([
    "Total",
    "",
    "",
    "",
    "",
    "",
    "",
    sums.consumption,
    "",
    sums.charge,
  ]);
  for (let c = 1; c <= headers.length; c++) {
    const cell = total.getCell(c);
    cell.font = { name: FONT, size: 11, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = { ...GRID, top: { style: "double", color: { argb: "FF808080" } } };
    cell.fill = TOTAL_FILL;
  }
  total.getCell(8).numFmt = flexibleFormat(sums.consumption);
  total.getCell(10).numFmt = "#,##0.00";

  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.pageSetup = {
    orientation: "landscape",
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: "1:1",
  };
}

/**
 * The meter reading sheet in the office's Excel layout: one header row
 * (bold, centred, wrapped), thin grid borders, zebra rows, centred cells and
 * a totals row. "All buildings" gives one worksheet per building.
 */
export async function exportMeterReadingsToExcel(options: {
  report: MeterReadingReport;
  companyName: string;
  buildingLabel: string;
}) {
  const mod = await import("exceljs");
  const Workbook = (mod.Workbook ??
    (mod as unknown as { default: typeof mod }).default.Workbook) as typeof mod.Workbook;
  const { report, companyName, buildingLabel } = options;
  const sym = currencySymbol();
  const typeLabel = METER_TYPE_LABEL[report.type];

  const wb: ExcelWorkbook = new Workbook();
  wb.creator = companyName || "SkyProperty";
  wb.created = new Date();
  wb.title = `${typeLabel} Meter Readings ${report.monthLabel}`;

  const used = new Set<string>();
  for (const group of groupByBuilding(report.rows)) {
    const ws = wb.addWorksheet(sheetName(group.buildingName || buildingLabel, used));
    fillSheet(ws, group.rows, report, sym);
  }
  if (wb.worksheets.length === 0) {
    fillSheet(wb.addWorksheet(sheetName(buildingLabel, used)), [], report, sym);
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const safe = (s: string) => s.replace(/[^\w-]+/g, "-").replace(/-+/g, "-").toLowerCase();
  const fileName = `${safe(typeLabel)}-meter-readings-${report.month}${
    buildingLabel === "All buildings" ? "" : `-${safe(buildingLabel).slice(0, 30)}`
  }.xlsx`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
