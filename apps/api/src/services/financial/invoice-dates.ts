/**
 * Default dates of a tenant Invoice: its due date (the Company's Invoice Due
 * Day of the invoice month) and the Billing Period of the Utility Charges on it.
 */
import type { UtilitiesPeriodMode } from "@/services/utility/utility-charge-rules";

export const DEFAULT_INVOICE_DUE_DAY = 5;

/** Company Invoice Due Day clamped to 1–28 (default the 5th). */
export function normalizeInvoiceDueDay(day: number | null | undefined): number {
  const n = Number(day);
  if (day == null || !Number.isFinite(n)) return DEFAULT_INVOICE_DUE_DAY;
  return Math.min(28, Math.max(1, Math.floor(n)));
}

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

/**
 * Due date of an Invoice: the Invoice Due Day of the invoice month (the month
 * of `invoiceMonth`, e.g. the rent period start), never before the lease starts.
 */
export function invoiceDueDate(input: {
  invoiceMonth: Date;
  dueDay: number | null | undefined;
  leaseStart?: Date | null;
}): Date {
  const day = normalizeInvoiceDueDay(input.dueDay);
  const due = new Date(input.invoiceMonth.getFullYear(), input.invoiceMonth.getMonth(), day, 0, 0, 0, 0);
  if (input.leaseStart) {
    const start = startOfLocalDay(input.leaseStart);
    if (start.getTime() > due.getTime()) return start;
  }
  return due;
}

const MONTH_RE = /^(\d{4})-(\d{2})$/;

/** "yyyy-MM" → first and last day of that month (local midnight). */
export function monthPeriod(month: string): { periodStart: Date; periodEnd: Date } | null {
  const m = MONTH_RE.exec(month);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  if (mo < 0 || mo > 11) return null;
  return {
    periodStart: new Date(y, mo, 1, 0, 0, 0, 0),
    periodEnd: new Date(y, mo + 1, 0, 0, 0, 0, 0),
  };
}

/** "yyyy-MM" of a date, shifted by `offset` months. */
export function monthKeyOf(d: Date, offset = 0): string {
  const shifted = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}`;
}

/** Default utilities month: the month before the invoice (rent) month. */
export function defaultUtilitiesMonth(invoiceMonth: Date): string {
  return monthKeyOf(invoiceMonth, -1);
}

/**
 * Billing Period of the Utility Charges on an Invoice: an explicit month or
 * explicit dates win; otherwise the legacy mode relative to the rent period
 * (previous calendar month by default, or the rent period itself).
 */
export function resolveUtilitiesPeriod(input: {
  rentPeriodStart: Date;
  rentPeriodEnd: Date;
  utilitiesMonth?: string | null;
  utilitiesPeriodStart?: Date | null;
  utilitiesPeriodEnd?: Date | null;
  mode?: UtilitiesPeriodMode | null;
}): { periodStart: Date; periodEnd: Date } {
  if (input.utilitiesPeriodStart && input.utilitiesPeriodEnd) {
    return {
      periodStart: startOfLocalDay(input.utilitiesPeriodStart),
      periodEnd: startOfLocalDay(input.utilitiesPeriodEnd),
    };
  }
  if (input.utilitiesMonth) {
    const p = monthPeriod(input.utilitiesMonth);
    if (p) return p;
  }
  if (input.mode === "SAME_AS_RENT") {
    return { periodStart: input.rentPeriodStart, periodEnd: input.rentPeriodEnd };
  }
  return monthPeriod(defaultUtilitiesMonth(input.rentPeriodStart))!;
}
