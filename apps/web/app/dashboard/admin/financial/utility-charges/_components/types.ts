export type UtilityChargeType = "ELECTRICITY" | "WATER" | "WASTE";

export const METERED_TYPES = ["ELECTRICITY", "WATER"] as const;

export const UTILITY_TYPE_LABEL: Record<UtilityChargeType, string> = {
  ELECTRICITY: "Electricity",
  WATER: "Water",
  WASTE: "Waste",
};

export type InHouseRate = {
  utilityCompanyId: string;
  ratePerUnit: number | null;
  fixedAmount: number | null;
  unitLabel: string | null;
};

/** One occupied Unit on the "Record readings" sheet. */
export type UtilityChargeUnitRow = {
  unitId: string;
  unitNumber: string;
  building: { id: string; name: string };
  lease: { id: string; rentAmount: number; occupantType: string } | null;
  tenant: { id: string; displayName: string | null } | null;
  rates: Partial<Record<UtilityChargeType, InHouseRate>>;
  previousReadings: Partial<Record<"ELECTRICITY" | "WATER", number>>;
  meterSerials?: Partial<Record<"ELECTRICITY" | "WATER", string | null>>;
  pendingCount: number;
  pendingAmount: number;
};

export type UtilityChargeBilling = "INVOICED" | "WAITING" | "NOT_BILLED";

export type UtilityChargeRow = {
  id: string;
  type: UtilityChargeType;
  periodStart: string;
  periodEnd: string;
  previousReading: number | null;
  currentReading: number | null;
  unitsUsed: number | null;
  ratePerUnit: number | null;
  amount: number;
  leaseId: string;
  unitId: string;
  invoiceId: string | null;
  /**
   * INVOICED — on an Invoice; WAITING — legacy only (recorded before charges
   * were always invoiced at once);
   * NOT_BILLED — zero usage, the Meter Reading is recorded but never billed.
   */
  billing?: UtilityChargeBilling;
  invoice: { id: string; invoiceNumber: string; status: string } | null;
  readingDate?: string | null;
  meterSerial?: string | null;
  unit: { unitNumber: string; building: { name: string } } | null;
  tenant: { displayName: string | null } | null;
  createdAt?: string;
  updatedAt?: string;
};

export type BulkChargeResult = {
  createdCount: number;
  failedCount: number;
  successes: Array<{
    index: number;
    unitId: string;
    type: UtilityChargeType;
    chargeId: string;
    amount: number;
  }>;
  failures: Array<{ index: number; unitId: string; type: UtilityChargeType; error: string }>;
};

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** ISO date (yyyy-mm-dd) bounds of the previous calendar month. */
export function previousMonthPeriod(now = new Date()): { start: string; end: string } {
  const start = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
  const end = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 0));
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

export function formatPeriod(start: string, end: string): string {
  const fmt = (d: string) =>
    new Date(d).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  return `${fmt(start)} – ${fmt(end)}`;
}
