import type { DateRange } from "./types";
import {
  businessCalendarMonthKey,
  getBusinessTimezone,
} from "@/utils/business-timezone";

/**
 * Calendar YYYY-MM in the business timezone (default Africa/Mogadishu).
 * Invoice `periodStartDate` values are stored via `startOfDay` (writer's local
 * midnight), e.g. 2026-09-01T00:00+03:00 → 2026-08-31T21:00Z.
 * Server-local or UTC `getMonth()` would wrongly attribute those to August on
 * a UTC deploy host.
 */
export function calendarMonthKey(d: Date): string {
  return businessCalendarMonthKey(d, getBusinessTimezone());
}

/** Normalize billing period to YYYY-MM. */
export function normalizeBillingMonthKey(
  raw: string | Date | null | undefined,
): string | null {
  if (raw == null) return null;
  if (raw instanceof Date) return calendarMonthKey(raw);

  const s = raw.trim();
  if (!s) return null;

  if (/^\d{4}-\d{2}$/.test(s)) return s;

  const shortMonth = s.match(/^(\d{4})-(\d{1,2})$/);
  if (shortMonth) {
    return `${shortMonth[1]}-${String(Number(shortMonth[2])).padStart(2, "0")}`;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return calendarMonthKey(parsed);

  return null;
}

export function billingMonthKeyInRange(key: string, range: DateRange): boolean {
  const { fromKey, toKey } = monthRangeKeys(range);
  return key >= fromKey && key <= toKey;
}

export function resolveFinancialPaymentBillingMonth(payment: {
  paymentMonth: string;
  paidAt: Date;
  invoice?: { periodStartDate: Date } | null;
}): string {
  if (payment.invoice?.periodStartDate) {
    return calendarMonthKey(payment.invoice.periodStartDate);
  }
  return (
    normalizeBillingMonthKey(payment.paymentMonth) ??
    calendarMonthKey(payment.paidAt)
  );
}

export function monthRangeKeys(range: DateRange): { fromKey: string; toKey: string } {
  return {
    fromKey: calendarMonthKey(range.from),
    toKey: calendarMonthKey(range.to),
  };
}
