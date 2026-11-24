/**
 * Calendar billing windows (month, quarter, half-year, year, week) and the
 * months <-> frequency mapping. Pure date arithmetic with no lease or Module
 * meaning, so any Module may compute its billing periods with it.
 *
 * Lifted unchanged from src/utils/lease-period.ts (pm) in brief 8, so assoc's
 * levy periods are PM's invoice periods. lease-period.ts re-exports these and
 * calls them; there is one implementation.
 */
import { PaymentFrequency } from "@prisma/client";
import {
  addMonths,
  addWeeks,
  addYears,
  endOfMonth,
  endOfWeek,
  endOfYear,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
} from "date-fns";

/** Map N months → PaymentFrequency mirror value. */
export function paymentFrequencyFromMonths(months: number): PaymentFrequency {
  switch (months) {
    case 1:
      return PaymentFrequency.MONTHLY;
    case 3:
      return PaymentFrequency.QUARTERLY;
    case 6:
      return PaymentFrequency.SEMI_ANNUALLY;
    case 12:
      return PaymentFrequency.ANNUALLY;
    default:
      return PaymentFrequency.CUSTOM;
  }
}

export type CalendarPeriodBounds = {
  periodStart: Date;
  periodEnd: Date;
};

/**
 * Standard calendar billing window that contains `date`.
 * MONTHLY: 1st–last of month; QUARTERLY: Jan–Mar / Apr–Jun / Jul–Sep / Oct–Dec;
 * SEMI_ANNUALLY: Jan–Jun / Jul–Dec; ANNUALLY: Jan 1–Dec 31;
 * WEEKLY: Monday–Sunday.
 */
export function calendarPeriodContaining(
  date: Date,
  frequency: PaymentFrequency | string | null | undefined,
): CalendarPeriodBounds | null {
  const d = startOfDay(date);
  switch (frequency) {
    case PaymentFrequency.WEEKLY:
    case "WEEKLY": {
      const periodStart = startOfWeek(d, { weekStartsOn: 1 });
      const periodEnd = startOfDay(endOfWeek(d, { weekStartsOn: 1 }));
      return { periodStart, periodEnd };
    }
    case PaymentFrequency.MONTHLY:
    case "MONTHLY":
      return {
        periodStart: startOfMonth(d),
        periodEnd: startOfDay(endOfMonth(d)),
      };
    case PaymentFrequency.QUARTERLY:
    case "QUARTERLY": {
      const q = Math.floor(d.getMonth() / 3);
      const periodStart = startOfDay(new Date(d.getFullYear(), q * 3, 1));
      const periodEnd = startOfDay(
        endOfMonth(new Date(d.getFullYear(), q * 3 + 2, 1)),
      );
      return { periodStart, periodEnd };
    }
    case PaymentFrequency.SEMI_ANNUALLY:
    case "SEMI_ANNUALLY": {
      const half = d.getMonth() < 6 ? 0 : 6;
      const periodStart = startOfDay(new Date(d.getFullYear(), half, 1));
      const periodEnd = startOfDay(
        endOfMonth(new Date(d.getFullYear(), half + 5, 1)),
      );
      return { periodStart, periodEnd };
    }
    case PaymentFrequency.ANNUALLY:
    case "ANNUALLY":
      return {
        periodStart: startOfYear(d),
        periodEnd: startOfDay(endOfYear(d)),
      };
    case PaymentFrequency.CUSTOM:
    case "CUSTOM":
    default:
      return null;
  }
}

/** First day of the next calendar billing period after `periodStart`. */
export function nextCalendarPeriodStart(
  periodStart: Date,
  frequency: PaymentFrequency | string | null | undefined,
): Date | null {
  const start = startOfDay(periodStart);
  switch (frequency) {
    case PaymentFrequency.WEEKLY:
    case "WEEKLY":
      return addWeeks(start, 1);
    case PaymentFrequency.MONTHLY:
    case "MONTHLY":
      return addMonths(start, 1);
    case PaymentFrequency.QUARTERLY:
    case "QUARTERLY":
      return addMonths(start, 3);
    case PaymentFrequency.SEMI_ANNUALLY:
    case "SEMI_ANNUALLY":
      return addMonths(start, 6);
    case PaymentFrequency.ANNUALLY:
    case "ANNUALLY":
      return addYears(start, 1);
    case PaymentFrequency.CUSTOM:
    case "CUSTOM":
    default:
      return null;
  }
}

/**
 * Calendar window of N months containing `date`.
 * For 1/3/6/12 uses standard month/quarter/half/year alignment;
 * other N: floor to start-of-month then N calendar months.
 */
export function calendarPeriodContainingMonths(
  date: Date,
  months: number,
): CalendarPeriodBounds | null {
  if (!Number.isFinite(months) || months < 1) return null;
  const n = Math.floor(months);
  const freq = paymentFrequencyFromMonths(n);
  if (freq !== PaymentFrequency.CUSTOM) {
    return calendarPeriodContaining(date, freq);
  }
  const d = startOfDay(date);
  const periodStart = startOfMonth(d);
  const periodEnd = startOfDay(subDays(addMonths(periodStart, n), 1));
  return { periodStart, periodEnd };
}

export function nextCalendarPeriodStartMonths(
  periodStart: Date,
  months: number,
): Date | null {
  if (!Number.isFinite(months) || months < 1) return null;
  const n = Math.floor(months);
  const freq = paymentFrequencyFromMonths(n);
  if (freq !== PaymentFrequency.CUSTOM) {
    return nextCalendarPeriodStart(periodStart, freq);
  }
  return addMonths(startOfDay(periodStart), n);
}
