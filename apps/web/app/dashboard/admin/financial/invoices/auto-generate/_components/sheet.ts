import { round2 } from "@/lib/charges";
import type {
  BulkInvoicePreviewRow,
  BulkRowUtility,
  MeteredUtilityType,
  RowDraft,
  SheetColumn,
} from "./types";

export const SHEET_COLUMNS: readonly SheetColumn[] = [
  "RENT",
  "DEPOSIT",
  "BACK_RENT",
  "ELECTRICITY",
  "WATER",
  "WASTE",
];

export const SHEET_COLUMN_LABELS: Record<SheetColumn, string> = {
  RENT: "Rent",
  DEPOSIT: "Deposit",
  BACK_RENT: "Back rent",
  ELECTRICITY: "Electricity",
  WATER: "Water",
  WASTE: "Waste",
};

export const METERED_TYPES: readonly MeteredUtilityType[] = ["ELECTRICITY", "WATER"];

export function emptyDraft(): RowDraft {
  return { rent: false, deposit: false, backRent: false, waste: false, readings: {} };
}

export function isDraftEmpty(d: RowDraft | undefined): boolean {
  if (!d) return true;
  return (
    !d.rent &&
    !d.deposit &&
    !d.backRent &&
    !d.waste &&
    METERED_TYPES.every((t) => !(d.readings[t] ?? "").trim())
  );
}

export function canBillRent(row: BulkInvoicePreviewRow): boolean {
  return !row.currentPeriod.alreadyInvoiced && row.currentPeriod.amount > 0;
}

export function canBillDeposit(row: BulkInvoicePreviewRow): boolean {
  return (
    row.securityDeposit > 0 &&
    !row.securityDepositCovered &&
    row.depositStatus === "UNINVOICED"
  );
}

export function canBillBackRent(row: BulkInvoicePreviewRow): boolean {
  return row.arrearsCount > 0 && row.arrearsTotal > 0;
}

/** Utility the row can still be billed for this period, or null. */
export function billableUtility(
  row: BulkInvoicePreviewRow,
  type: MeteredUtilityType | "WASTE",
): BulkRowUtility | null {
  const u = row.utilities?.[type];
  if (!u || u.alreadyCharged) return null;
  return u;
}

export function canBillWaste(row: BulkInvoicePreviewRow): boolean {
  const u = billableUtility(row, "WASTE");
  return !!u && (u.fixedAmount ?? 0) > 0;
}

export type MeterLine =
  | { kind: "empty" }
  | { kind: "error"; message: string }
  | {
      kind: "ok";
      previous: number;
      current: number;
      units: number;
      rate: number;
      amount: number;
    };

/** Price a typed meter reading the way the server does: (current − previous) × rate. */
export function priceMeterReading(
  u: BulkRowUtility | null,
  raw: string | undefined,
): MeterLine {
  const text = (raw ?? "").trim();
  if (!u || !text) return { kind: "empty" };
  const current = Number(text);
  if (!Number.isFinite(current) || current < 0) {
    return { kind: "error", message: "Enter a valid reading" };
  }
  const previous = u.previousReading ?? 0;
  if (current < previous) {
    return { kind: "error", message: `Below previous (${previous})` };
  }
  const rate = u.ratePerUnit ?? 0;
  if (!(rate > 0)) return { kind: "error", message: "No tariff set" };
  const units = round2(current - previous);
  return { kind: "ok", previous, current, units, rate, amount: round2(units * rate) };
}

export type RowBill = {
  amounts: Record<SheetColumn, number>;
  meters: Record<MeteredUtilityType, MeterLine>;
  total: number;
  /** Invoices this row creates: one (back rent, rent, deposit and utilities together) or none. */
  invoiceCount: number;
  hasError: boolean;
  /** Payload for POST bulk-generate, or null when nothing is billed. */
  selection: BulkSelectionPayload | null;
};

export type BulkSelectionPayload = {
  leaseId: string;
  includeRent: boolean;
  includeSecurityDeposit: boolean;
  includeBackRent: boolean;
  utilities: Array<{ type: MeteredUtilityType | "WASTE"; currentReading?: number }>;
};

export function computeRowBill(
  row: BulkInvoicePreviewRow,
  draft: RowDraft | undefined,
  active: Record<SheetColumn, boolean>,
): RowBill {
  const d = draft ?? emptyDraft();
  const amounts: Record<SheetColumn, number> = {
    RENT: 0,
    DEPOSIT: 0,
    BACK_RENT: 0,
    ELECTRICITY: 0,
    WATER: 0,
    WASTE: 0,
  };
  const rent = active.RENT && d.rent && canBillRent(row);
  const deposit = active.DEPOSIT && d.deposit && canBillDeposit(row);
  const backRent = active.BACK_RENT && d.backRent && canBillBackRent(row);
  const waste = active.WASTE && d.waste && canBillWaste(row);
  if (rent) amounts.RENT = row.currentPeriod.amount;
  if (deposit) amounts.DEPOSIT = row.securityDeposit;
  if (backRent) amounts.BACK_RENT = row.arrearsTotal;
  if (waste) amounts.WASTE = round2(row.utilities?.WASTE?.fixedAmount ?? 0);

  const utilities: BulkSelectionPayload["utilities"] = [];
  const meters = {} as Record<MeteredUtilityType, MeterLine>;
  let hasError = false;
  for (const t of METERED_TYPES) {
    const line = active[t]
      ? priceMeterReading(billableUtility(row, t), d.readings[t])
      : ({ kind: "empty" } as MeterLine);
    meters[t] = line;
    if (line.kind === "error") hasError = true;
    if (line.kind === "ok") {
      amounts[t] = line.amount;
      utilities.push({ type: t, currentReading: line.current });
    }
  }
  if (waste) utilities.push({ type: "WASTE" });

  const total = round2(Object.values(amounts).reduce((s, n) => s + n, 0));
  // Everything selected for a lease goes on one invoice (back rent = one rent line per period).
  const invoiceCount = rent || deposit || backRent || utilities.length > 0 ? 1 : 0;
  const selection: BulkSelectionPayload | null =
    invoiceCount > 0
      ? {
          leaseId: row.leaseId,
          includeRent: rent,
          includeSecurityDeposit: deposit,
          includeBackRent: backRent,
          utilities,
        }
      : null;

  return { amounts, meters, total, invoiceCount, hasError, selection };
}

export function formatReading(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "0";
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}
