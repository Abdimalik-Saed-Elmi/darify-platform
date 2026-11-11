import type { DateRange } from "./types";
import { businessCalendarMonthKey } from "@/utils/business-timezone";

/**
 * Calendar YYYY-MM in the Company's zone (Brief 15 A: the Company's own `timezone`, read by the
 * caller with platform's `companyTimeZone`; the server-wide BUSINESS_TZ is retired). Report ranges
 * are built at the Company's midnights, and Invoice periods are date labels (UTC midnight, R10-G3(a))
 * that fall on the same date in any zone at or east of UTC.
 */
export function calendarMonthKey(d: Date, timeZone: string): string {
  return businessCalendarMonthKey(d, timeZone);
}

/** Normalize billing period to YYYY-MM. */
export function normalizeBillingMonthKey(
  raw: string | Date | null | undefined,
  timeZone: string,
): string | null {
  if (raw == null) return null;
  if (raw instanceof Date) return calendarMonthKey(raw, timeZone);

  const s = raw.trim();
  if (!s) return null;

  if (/^\d{4}-\d{2}$/.test(s)) return s;

  const shortMonth = s.match(/^(\d{4})-(\d{1,2})$/);
  if (shortMonth) {
    return `${shortMonth[1]}-${String(Number(shortMonth[2])).padStart(2, "0")}`;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return calendarMonthKey(parsed, timeZone);

  return null;
}

export function billingMonthKeyInRange(key: string, range: DateRange, timeZone: string): boolean {
  const { fromKey, toKey } = monthRangeKeys(range, timeZone);
  return key >= fromKey && key <= toKey;
}

export function resolveFinancialPaymentBillingMonth(
  payment: {
    paymentMonth: string;
    paidAt: Date;
    invoice?: { periodStartDate: Date } | null;
  },
  timeZone: string,
): string {
  if (payment.invoice?.periodStartDate) {
    return calendarMonthKey(payment.invoice.periodStartDate, timeZone);
  }
  return (
    normalizeBillingMonthKey(payment.paymentMonth, timeZone) ??
    calendarMonthKey(payment.paidAt, timeZone)
  );
}

export function monthRangeKeys(range: DateRange, timeZone: string): { fromKey: string; toKey: string } {
  return {
    fromKey: calendarMonthKey(range.from, timeZone),
    toKey: calendarMonthKey(range.to, timeZone),
  };
}
