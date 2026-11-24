import { PaymentFrequency } from "@prisma/client";
import { addMonths, startOfDay, subDays } from "date-fns";
import { calendarPeriodContaining, calendarPeriodContainingMonths, type CalendarPeriodBounds } from "@/utils/calendar-period";

// Calendar windows are module-neutral and live in src/utils/calendar-period.ts (brief 8 lift).
export {
  paymentFrequencyFromMonths,
  calendarPeriodContaining,
  nextCalendarPeriodStart,
  calendarPeriodContainingMonths,
  nextCalendarPeriodStartMonths,
  type CalendarPeriodBounds,
} from "@/utils/calendar-period";

/** Runtime-safe billing period standard (avoids Prisma enum when client is stale). */
export const BILLING_PERIOD_STANDARD = {
  LEASE_MONTHS: "LEASE_MONTHS",
  CALENDAR: "CALENDAR",
} as const;

export type BillingPeriodStandardValue =
  (typeof BILLING_PERIOD_STANDARD)[keyof typeof BILLING_PERIOD_STANDARD];

/** Months covered by a billing frequency (WEEKLY has no month multiplier). */
export function paymentFrequencyMonths(
  frequency: PaymentFrequency | string | null | undefined,
): number | null {
  switch (frequency) {
    case PaymentFrequency.MONTHLY:
    case "MONTHLY":
      return 1;
    case PaymentFrequency.QUARTERLY:
    case "QUARTERLY":
      return 3;
    case PaymentFrequency.SEMI_ANNUALLY:
    case "SEMI_ANNUALLY":
      return 6;
    case PaymentFrequency.ANNUALLY:
    case "ANNUALLY":
      return 12;
    case PaymentFrequency.WEEKLY:
    case "WEEKLY":
    case PaymentFrequency.CUSTOM:
    case "CUSTOM":
    default:
      return null;
  }
}

/**
 * Resolve period length in months.
 * Prefers billingPeriodMonths; falls back to paymentFrequency mapping.
 */
export function resolveBillingPeriodMonths(
  billingPeriodMonths?: number | null,
  frequency?: PaymentFrequency | string | null,
): number | null {
  if (
    billingPeriodMonths != null &&
    Number.isFinite(billingPeriodMonths) &&
    billingPeriodMonths >= 1
  ) {
    return Math.min(120, Math.floor(billingPeriodMonths));
  }
  return paymentFrequencyMonths(frequency);
}

/**
 * Amount due each billing period = monthly rent × N months.
 * When months cannot be resolved (WEEKLY / unknown), use rentAmount as-is.
 */
export function periodRentAmount(
  rentAmount: number,
  monthsOrFrequency:
    | number
    | PaymentFrequency
    | string
    | null
    | undefined,
  billingPeriodMonths?: number | null,
): number {
  let months: number | null;
  if (typeof monthsOrFrequency === "number") {
    months =
      Number.isFinite(monthsOrFrequency) && monthsOrFrequency >= 1
        ? Math.floor(monthsOrFrequency)
        : null;
  } else if (billingPeriodMonths != null) {
    months = resolveBillingPeriodMonths(billingPeriodMonths, monthsOrFrequency);
  } else {
    months = paymentFrequencyMonths(monthsOrFrequency);
  }
  const amount = months != null ? rentAmount * months : rentAmount;
  return Math.round(amount * 100) / 100;
}

/**
 * Period rent from the live lease: monthly rentAmount × billing period months.
 * Guards null/NaN/negative legacy values. Never reads schedules or prior invoices.
 */
export function resolveLeasePeriodRent(lease: {
  rentAmount: number | null | undefined;
  billingPeriodMonths?: number | null;
  paymentFrequency?: PaymentFrequency | string | null;
}): number {
  const monthly = Number(lease.rentAmount);
  if (!Number.isFinite(monthly) || monthly <= 0) return 0;
  return periodRentAmount(
    monthly,
    lease.paymentFrequency,
    lease.billingPeriodMonths,
  );
}

/** Lease-anchored period: [start, start+N months). End shown as day before next start. */
export function leaseAnchoredPeriod(
  periodStart: Date,
  months: number,
): CalendarPeriodBounds {
  const start = startOfDay(periodStart);
  const nextStart = addMonths(start, months);
  return {
    periodStart: start,
    periodEnd: startOfDay(subDays(nextStart, 1)),
  };
}

export function nextLeaseAnchoredPeriodStart(
  periodStart: Date,
  months: number,
): Date {
  return addMonths(startOfDay(periodStart), months);
}

/**
 * Billing period containing `ref` for the company standard + N months
 * (or WEEKLY calendar when frequency is weekly and months unresolved).
 */
export function billingPeriodContaining(
  ref: Date,
  opts: {
    standard: BillingPeriodStandardValue | string;
    months: number | null;
    frequency?: PaymentFrequency | string | null;
    leaseStart: Date;
  },
): CalendarPeriodBounds | null {
  const leaseStart = startOfDay(opts.leaseStart);
  const d = startOfDay(ref);

  if (
    (opts.frequency === PaymentFrequency.WEEKLY ||
      opts.frequency === "WEEKLY") &&
    opts.months == null
  ) {
    return calendarPeriodContaining(d, PaymentFrequency.WEEKLY);
  }

  const n = opts.months;
  if (n == null || n < 1) return null;

  const standard = opts.standard;

  if (standard === BILLING_PERIOD_STANDARD.CALENDAR) {
    return calendarPeriodContainingMonths(d, n);
  }

  // LEASE_MONTHS: find the anniversary period containing `d`
  if (d.getTime() < leaseStart.getTime()) {
    return leaseAnchoredPeriod(leaseStart, n);
  }

  let periodStart = leaseStart;
  let guard = 0;
  while (guard < 500) {
    const bounds = leaseAnchoredPeriod(periodStart, n);
    const nextStart = nextLeaseAnchoredPeriodStart(periodStart, n);
    if (
      d.getTime() >= bounds.periodStart.getTime() &&
      d.getTime() < nextStart.getTime()
    ) {
      return bounds;
    }
    if (d.getTime() < bounds.periodStart.getTime()) {
      return bounds;
    }
    periodStart = nextStart;
    guard++;
  }
  return leaseAnchoredPeriod(periodStart, n);
}
