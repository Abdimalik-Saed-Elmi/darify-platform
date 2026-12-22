/**
 * Rent Billing Periods carried by an Invoice.
 *
 * An Invoice may carry several rent periods — back rent for unpaid earlier
 * months plus the current month — stored in `Invoice.rentPeriods`. Older
 * invoices (rentPeriods null) carry one rent period: periodStartDate–periodEndDate.
 * No rent period is ever invoiced twice (CONTEXT.md, Billing Period).
 */
import { calendarMonthKey } from "@/services/report/billing-month-attribution";
import type { BilledUnder } from "@/utils/lease-rent";

export type RentPeriodKind = "BACK_RENT" | "CURRENT";

/** A rent line; `BilledUnder` (full rent and lease discount of the time) is written by the system on every new line. */
export type RentPeriod = BilledUnder & {
  periodStart: Date;
  periodEnd: Date;
  dueDate?: Date | null;
  amount: number;
  kind: RentPeriodKind;
};

/** JSON shape stored in Invoice.rentPeriods (dates as ISO strings). */
export type StoredRentPeriod = BilledUnder & {
  periodStart: string;
  periodEnd: string;
  dueDate?: string | null;
  amount: number;
  kind: RentPeriodKind;
};

/** The `BilledUnder` keys of a stored line that hold what they should; others are left out. */
function billedUnderOf(r: Record<string, unknown>): BilledUnder {
  const fullRent = typeof r.fullRent === "number" && Number.isFinite(r.fullRent) && r.fullRent >= 0 ? round2(r.fullRent) : undefined;
  const discountType = typeof r.discountType === "string" ? r.discountType : undefined;
  const discountAmount = typeof r.discountAmount === "number" && Number.isFinite(r.discountAmount) ? r.discountAmount : undefined;
  return {
    ...(fullRent !== undefined ? { fullRent } : {}),
    ...(discountType !== undefined ? { discountType } : {}),
    ...(discountAmount !== undefined ? { discountAmount } : {}),
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toDate(v: unknown): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Stored rentPeriods → typed periods sorted by start; null when absent/empty. */
export function parseRentPeriods(json: unknown): RentPeriod[] | null {
  if (!Array.isArray(json) || json.length === 0) return null;
  const out: RentPeriod[] = [];
  for (const raw of json) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const periodStart = toDate(r.periodStart);
    const periodEnd = toDate(r.periodEnd);
    if (!periodStart || !periodEnd) continue;
    const amount = Number(r.amount);
    out.push({
      periodStart,
      periodEnd,
      dueDate: toDate(r.dueDate),
      amount: Number.isFinite(amount) ? round2(Math.max(0, amount)) : 0,
      kind: r.kind === "BACK_RENT" ? "BACK_RENT" : "CURRENT",
      ...billedUnderOf(r),
    });
  }
  if (out.length === 0) return null;
  return out.sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
}

export function serializeRentPeriods(periods: RentPeriod[]): StoredRentPeriod[] {
  return periods.map((p) => ({
    periodStart: p.periodStart.toISOString(),
    periodEnd: p.periodEnd.toISOString(),
    ...(p.dueDate ? { dueDate: p.dueDate.toISOString() } : {}),
    amount: round2(p.amount),
    kind: p.kind,
    ...billedUnderOf(p as unknown as Record<string, unknown>),
  }));
}

/**
 * Put several rent periods on one Invoice: sorted, the rent amount is their sum
 * and the invoice period their span (earliest start → latest end).
 */
export function mergeRentPeriods(periods: RentPeriod[]): {
  periods: RentPeriod[];
  rentAmount: number;
  periodStart: Date;
  periodEnd: Date;
} | null {
  const usable = periods.filter((p) => p.amount > 0);
  if (usable.length === 0) return null;
  const sorted = [...usable].sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
  return {
    periods: sorted,
    rentAmount: round2(sorted.reduce((s, p) => s + p.amount, 0)),
    periodStart: new Date(Math.min(...sorted.map((p) => p.periodStart.getTime()))),
    periodEnd: new Date(Math.max(...sorted.map((p) => p.periodEnd.getTime()))),
  };
}

/** The fields of an Invoice needed to know which rent periods it covers. */
export type RentCoverageInvoice = {
  id: string;
  invoiceNumber: string;
  periodStartDate: Date;
  periodEndDate: Date;
  rentAmount: number | null;
  rentPeriods?: unknown;
  isUtilityOnly?: boolean | null;
  status?: string;
  isDeleted?: boolean;
};

/**
 * Rent periods an Invoice covers: its rentPeriods, else its own period.
 * Utility-only, cancelled, deleted and no-rent (deposit-only) invoices cover none.
 */
export function invoiceRentPeriods(inv: RentCoverageInvoice): RentPeriod[] {
  if (inv.isUtilityOnly || inv.status === "CANCELLED" || inv.isDeleted) return [];
  const stored = parseRentPeriods(inv.rentPeriods);
  if (stored) return stored;
  // rentAmount 0 = an invoice that billed no rent (deposit / utilities only).
  if (inv.rentAmount === 0) return [];
  return [
    {
      periodStart: inv.periodStartDate,
      periodEnd: inv.periodEndDate,
      amount: inv.rentAmount ?? 0,
      kind: "CURRENT",
    },
  ];
}

const DAY = 24 * 60 * 60 * 1000;

/** Whole-day index (tolerates off-by-hours timezone storage). */
function dayIndex(d: Date): number {
  return Math.round(d.getTime() / DAY);
}

/**
 * Two rent periods clash when they are the same period or overlap by more than
 * a shared boundary day (Aug 1–Sep 1 and Sep 1–Sep 30 do not clash).
 */
export function rentPeriodsClash(
  a: { periodStart: Date; periodEnd: Date },
  b: { periodStart: Date; periodEnd: Date },
): boolean {
  const as = dayIndex(a.periodStart);
  const ae = dayIndex(a.periodEnd);
  const bs = dayIndex(b.periodStart);
  const be = dayIndex(b.periodEnd);
  if (as === bs && ae === be) return true;
  return as < be && bs < ae;
}

/** First invoice (in the given order) whose rent already covers `period`. */
export function findCoveringInvoice<T extends RentCoverageInvoice>(
  invoices: T[],
  period: { periodStart: Date; periodEnd: Date },
): T | null {
  for (const inv of invoices) {
    if (invoiceRentPeriods(inv).some((p) => rentPeriodsClash(p, period))) return inv;
  }
  return null;
}

/**
 * The Invoice covering a Rent Schedule period (matched by calendar month of the
 * period start, ADR 0001) and the rent period on it.
 */
export function findInvoiceForScheduleMonth<T extends RentCoverageInvoice>(
  invoices: T[],
  schedulePeriodStart: Date,
  timeZone: string,
  /** How a period is known; by default the calendar month it starts in (a weekly lease's are known by their day). */
  periodKey?: (d: Date) => string,
): { invoice: T; period: RentPeriod; index: number; periods: RentPeriod[] } | null {
  const monthKey = periodKey ?? ((d: Date) => calendarMonthKey(d, timeZone));
  const key = monthKey(schedulePeriodStart);
  for (const invoice of invoices) {
    const periods = invoiceRentPeriods(invoice);
    const index = periods.findIndex((p) => monthKey(p.periodStart) === key);
    if (index >= 0) return { invoice, period: periods[index], index, periods };
  }
  return null;
}

/**
 * Rent paid toward one rent period of an Invoice: the invoice's collected rent
 * settles its periods oldest first.
 */
export function rentPaidForPeriod(periods: RentPeriod[], index: number, rentPaid: number): number {
  let remaining = Math.max(0, rentPaid);
  // One period (incl. legacy invoices without a stored rent amount) takes it all.
  if (periods.length === 1) return index === 0 ? round2(remaining) : 0;
  for (let i = 0; i < periods.length; i++) {
    const share = Math.min(periods[i].amount, remaining);
    if (i === index) return round2(share);
    remaining -= share;
  }
  return 0;
}
