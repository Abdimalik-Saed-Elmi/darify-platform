export type MeterUtilityType = "ELECTRICITY" | "WATER";

export type MeterReadingRow = {
  month: string;
  category: string;
  buildingName: string;
  unitNumber: string;
  tenantName: string | null;
  meterSerial: string | null;
  readingDate: string | null;
  previousReading: number | null;
  currentReading: number | null;
  consumption: number | null;
  tariff: number | null;
  charge: number | null;
};

export type MeterReadingReport = {
  type: MeterUtilityType;
  month: string;
  /** "Sep-2026" */
  monthLabel: string;
  /** "kWh", "KW", "m³" */
  unitLabel: string;
  currentTariff: number | null;
  rows: MeterReadingRow[];
  totals: {
    consumption: number;
    charge: number;
    readUnits: number;
    totalUnits: number;
  };
};

export const METER_TYPE_LABEL: Record<MeterUtilityType, string> = {
  ELECTRICITY: "Electricity",
  WATER: "Water",
};

/** Current calendar month as YYYY-MM. */
export function currentMonth(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return currentMonth(d);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ISO date → "30-Sep-2026" (date part only, no timezone shift). */
export function formatReadingDate(iso: string | null): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return "";
  return `${m[3]}-${MONTHS[Number(m[2]) - 1]}-${m[1]}`;
}

const readingFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** Meter values: separators, up to 2 decimals, blank when missing. */
export function formatReading(n: number | null): string {
  return n == null ? "" : readingFormat.format(n);
}

/** Fraction digits a tariff needs (2–4), so 0.125 is not rounded to 0.13. */
export function tariffDecimals(n: number | null): number {
  if (n == null) return 2;
  const frac = String(n).split(".")[1]?.length ?? 0;
  return Math.min(4, Math.max(2, frac));
}

/** Rows grouped by building, preserving the server's unit order. */
export function groupByBuilding(rows: MeterReadingRow[]) {
  const groups: { buildingName: string; rows: MeterReadingRow[] }[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.buildingName === row.buildingName) last.rows.push(row);
    else groups.push({ buildingName: row.buildingName, rows: [row] });
  }
  return groups;
}

export function sumRows(rows: MeterReadingRow[]) {
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    consumption: round(rows.reduce((s, r) => s + (r.consumption ?? 0), 0)),
    charge: round(rows.reduce((s, r) => s + (r.charge ?? 0), 0)),
    read: rows.filter((r) => r.currentReading != null).length,
  };
}
