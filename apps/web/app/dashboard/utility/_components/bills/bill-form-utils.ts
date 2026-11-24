import { endOfMonth, format, setDate, startOfMonth } from "date-fns";
import { Droplets, Trash2, Zap, type LucideIcon } from "lucide-react";
import {
  UTILITY_TYPE_BADGE,
  type AssignedUtilityCompany,
  type UtilityType,
} from "../types";

export type OccupiedUnit = {
  id: string;
  unitNumber: string;
  floorNumber: number;
  building: { id: string; name: string };
  tenant: {
    id: string;
    displayName: string | null;
    contactPhone: string | null;
  } | null;
};

export type BillingContext = {
  unit: OccupiedUnit;
  previousReading: number;
  previousBalance: number;
  ratePerUnit: number;
  fixedAmount?: number | null;
  unitLabel: string;
  billingMode?: "METERED" | "FIXED";
  utilityType?: "ELECTRICITY" | "WATER" | "WASTE";
};

export type BillFormMode = "single" | "bulk";

export type BulkBillRow = {
  key: string;
  unitId: string;
  unit: OccupiedUnit | null;
  previousReading: string;
  currentReading: string;
  previousBalance: string;
  fixedAmount: string;
  rate: number;
  unitLabel: string;
  loadingContext: boolean;
  error: string | null;
};

export const TYPE_META: Record<
  UtilityType,
  { icon: LucideIcon; hint: string; gradient: string }
> = {
  ELECTRICITY: {
    icon: Zap,
    hint: "Metered · usage × rate",
    gradient: "from-amber-400 to-amber-600",
  },
  WATER: {
    icon: Droplets,
    hint: "Metered · usage × rate",
    gradient: "from-sky-400 to-teal-600",
  },
  WASTE: {
    icon: Trash2,
    hint: "Fixed fee per period",
    gradient: "from-emerald-400 to-teal-700",
  },
};

export function companyHeaders(companyId: string): HeadersInit {
  return { "X-Utility-Company-Id": companyId };
}

export function parseNumericInput(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "-" || trimmed === ".") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatReadingInput(value: string) {
  if (value === "") return value;
  const parsed = parseNumericInput(value);
  return parsed != null ? String(parsed) : value;
}

export function computeLive(
  previousReading: number,
  currentReading: number | null,
  rate: number,
  previousBalance: number,
) {
  const current = currentReading ?? previousReading;
  const unitsUsed = Math.max(0, current - previousReading);
  const usageCost = Math.round(unitsUsed * rate * 100) / 100;
  const totalAmount = Math.round((usageCost + previousBalance) * 100) / 100;
  return { unitsUsed, usageCost, totalAmount };
}

export function formatUnitLabel(unit: OccupiedUnit) {
  const tenant = unit.tenant?.displayName;
  return `${unit.unitNumber} · ${unit.building.name}${tenant ? ` · ${tenant}` : ""}`;
}

export function pickCompanyForType(
  companies: AssignedUtilityCompany[],
  type: UtilityType,
) {
  const matches = companies.filter((c) => c.type === type);
  return matches.length === 1 ? matches[0] : null;
}

export function getTypeBadge(type: UtilityType) {
  return UTILITY_TYPE_BADGE[type];
}

export function newBulkRowKey() {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** yyyy-MM-dd defaults for new bills: 1st, last day, and 5th of the current month. */
export function defaultBillPeriodDates(referenceDate: Date = new Date()) {
  const monthStart = startOfMonth(referenceDate);
  return {
    periodStart: format(monthStart, "yyyy-MM-dd"),
    periodEnd: format(endOfMonth(referenceDate), "yyyy-MM-dd"),
    dueDate: format(setDate(monthStart, 5), "yyyy-MM-dd"),
  };
}

export function emptyBulkRow(): BulkBillRow {
  return {
    key: newBulkRowKey(),
    unitId: "",
    unit: null,
    previousReading: "",
    currentReading: "",
    previousBalance: "",
    fixedAmount: "",
    rate: 0,
    unitLabel: "KW",
    loadingContext: false,
    error: null,
  };
}

/** Unit IDs that appear more than once across bulk rows. */
export function findDuplicateUnitIds(rows: BulkBillRow[]): string[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.unitId) continue;
    counts.set(row.unitId, (counts.get(row.unitId) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => id);
}

export function bulkRowsGrandTotal(
  rows: BulkBillRow[],
  isFixed: boolean,
): { billCount: number; totalAmount: number } {
  let totalAmount = 0;
  let billCount = 0;
  for (const row of rows) {
    if (!row.unitId || row.loadingContext) continue;
    billCount += 1;
    const bal = parseNumericInput(row.previousBalance) ?? 0;
    if (isFixed) {
      const fixed = parseNumericInput(row.fixedAmount) ?? 0;
      totalAmount += Math.round((fixed + bal) * 100) / 100;
    } else {
      const prev = parseNumericInput(row.previousReading) ?? 0;
      const curr = parseNumericInput(row.currentReading);
      totalAmount += computeLive(prev, curr, row.rate, bal).totalAmount;
    }
  }
  return { billCount, totalAmount: Math.round(totalAmount * 100) / 100 };
}
