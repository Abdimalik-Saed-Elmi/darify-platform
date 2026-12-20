/**
 * THE RENT OF A LEASE FOR ONE BILLING PERIOD, AFTER ITS DISCOUNT. Every rent the system invoices, schedules or
 * suggests comes from `leaseRentForPeriod`; nothing else takes a discount off.
 *
 *  - PERCENTAGE comes off each period's rent, rounded to the cent.
 *  - FIXED is one amount for the whole lease, spread evenly over its months. After the last of them there is none.
 *  - The invoices of the whole term add up to the total on the lease form, to the cent: the last period of the term
 *    takes the rounding.
 *  - The rent never goes below 0 or above the full rent. The Security Deposit and utilities are not rent.
 *
 * A lease without a discount gives `resolveLeasePeriodRent`, untouched.
 */
import type { PaymentFrequency } from "@prisma/client";
import { periodRentAmount, resolveBillingPeriodMonths, resolveLeasePeriodRent } from "@/utils/lease-period";

export type LeaseTerm = {
  startDate: Date;
  endDate?: Date | null;
  numberOfMonths?: number | null;
  leasePeriodMonths?: number | null;
};

export type RentedLease = LeaseTerm & {
  rentAmount: number | null | undefined;
  billingPeriodMonths?: number | null;
  paymentFrequency?: PaymentFrequency | string | null;
  discountType?: string | null;
  discountAmount?: number | null;
};

/** `fullRent` less `discount` is `rent`: the amount to charge. */
export type LeaseRent = { fullRent: number; discount: number; rent: number };

const DAY = 24 * 60 * 60 * 1000;

/** Money to whole cents, half up; the digits a double cannot hold are dropped first (1.005 is 101 cents). */
const toCents = (n: number) => Math.round(Number((n * 100).toPrecision(14)));

/** The calendar day a stored date means: a company-midnight instant and a UTC-midnight label read the same. */
const dayOf = (d: Date) => new Date(Math.round(d.getTime() / DAY) * DAY);

/** Months from `from` to `to` by the calendar; a period is known by the month it starts in. */
const calendarMonths = (from: Date, to: Date) =>
  (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();

/** The months a lease runs for: its number of months, else its length, else the whole months of its dates. Null: none. */
export function leaseTermMonths(lease: LeaseTerm): number | null {
  const stated = lease.numberOfMonths || lease.leasePeriodMonths;
  if (stated && stated > 0) return stated;
  if (!lease.endDate) return null;
  const start = dayOf(lease.startDate);
  const after = new Date(dayOf(lease.endDate).getTime() + DAY); // the end day is part of the lease
  const months = calendarMonths(start, after) - (after.getUTCDate() < start.getUTCDate() ? 1 : 0);
  return months > 0 ? months : null;
}

/** What a fixed discount has taken off by the end of month `months` of the term (a week ends inside one). */
function fixedDiscountBy(months: number, term: number, total: number, monthlyRent: number): number {
  if (months <= 0) return 0;
  if (months >= term) return total;
  // The months left can take no more than their rent, so what they cannot take comes off before them.
  return Math.max(Math.floor(months * Math.floor(total / term)), total - Math.floor((term - months) * monthlyRent));
}

function fixedDiscount(lease: RentedLease, start: Date, months: number | null): number {
  const term = leaseTermMonths(lease);
  if (!term) return 0; // refused when the lease is saved; nothing to spread it over
  const leaseStart = dayOf(lease.startDate);
  let from = calendarMonths(leaseStart, start);
  let to = from + (months ?? 1);
  let monthlyRent = toCents(Number(lease.rentAmount));
  if (months == null && String(lease.paymentFrequency) === "WEEKLY") {
    // Weeks share the discount by their days.
    const position = (day: Date) => {
      const monthLength = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
      return calendarMonths(leaseStart, day) + (day.getUTCDate() - leaseStart.getUTCDate()) / monthLength;
    };
    from = position(start);
    to = position(new Date(start.getTime() + 7 * DAY));
    monthlyRent *= 4;
  }
  const total = Math.min(toCents(lease.discountAmount ?? 0), term * monthlyRent);
  return fixedDiscountBy(to, term, total, monthlyRent) - fixedDiscountBy(from, term, total, monthlyRent);
}

function rentAfterPercentage(lease: RentedLease, start: Date, months: number | null): number {
  const monthly = Number(lease.rentAmount);
  const kept = (100 - (lease.discountAmount ?? 0)) / 100;
  const usual = toCents(monthly * (months ?? 1) * kept);
  const term = leaseTermMonths(lease);
  if (!term || months == null) return usual;
  // Periods of the term, the first being the one the lease starts in. The last one takes the rounding.
  const from = calendarMonths(dayOf(lease.startDate), start);
  const index = Math.max(0, Math.ceil(from / months));
  const periods = index + Math.ceil((term - from) / months);
  if (index >= periods) return usual;
  const total = toCents(monthly * months * periods * kept);
  const chargedBy = (n: number) => (n === periods ? total : Math.min(n * usual, total));
  return chargedBy(index + 1) - chargedBy(index);
}

/**
 * The rent to charge for the period starting on `periodStart`. `billingMonths` is the length of that period in months
 * when it is not the lease's own (an invoice made by hand for another length).
 */
export function leaseRentForPeriod(lease: RentedLease, periodStart: Date, billingMonths?: number): LeaseRent {
  const fullRent = billingMonths ? periodRentAmount(Math.max(0, Number(lease.rentAmount) || 0), billingMonths) : resolveLeasePeriodRent(lease);
  const none = { fullRent, discount: 0, rent: fullRent };
  if (!(fullRent > 0) || !((lease.discountAmount ?? 0) > 0)) return none;

  const months = billingMonths ?? resolveBillingPeriodMonths(lease.billingPeriodMonths, lease.paymentFrequency);
  const start = dayOf(periodStart);
  const full = toCents(fullRent);
  let rent: number;
  if (lease.discountType === "PERCENTAGE") rent = rentAfterPercentage(lease, start, months);
  else if (lease.discountType === "FIXED") rent = full - fixedDiscount(lease, start, months);
  else return none;

  rent = Math.min(full, Math.max(0, rent));
  if (rent === full) return none;
  return { fullRent, discount: (full - rent) / 100, rent: rent / 100 };
}

/**
 * An Invoice's notes with its lease discount in words, when the periods on it were charged at the discounted rent. An
 * Invoice has no field for the full rent: this line is where a reader finds it.
 */
export function withRentDiscountNote(
  notes: string | null | undefined,
  lease: RentedLease,
  periods: ReadonlyArray<{ periodStart: Date; amount: number }>,
  billingMonths?: number,
): string | undefined {
  const pricedAt = (months?: number) => periods.map((p) => ({ amount: p.amount, ...leaseRentForPeriod(lease, p.periodStart, months) }));
  const isCharged = (priced: ReturnType<typeof pricedAt>) => priced.every((r) => toCents(r.amount) === toCents(r.rent));
  const own = pricedAt();
  const rents = isCharged(own) ? own : pricedAt(billingMonths);
  const sum = (pick: (r: (typeof rents)[number]) => number) => (rents.reduce((s, r) => s + toCents(pick(r)), 0) / 100).toFixed(2);
  if (!isCharged(rents) || !rents.some((r) => r.discount > 0)) return notes ?? undefined;
  const percent = lease.discountType === "PERCENTAGE" ? ` (${lease.discountAmount}%)` : "";
  const line = `Full rent ${sum((r) => r.fullRent)}, lease discount${percent} ${sum((r) => r.discount)}, rent charged ${sum((r) => r.rent)}.`;
  return notes ? `${notes}\n${line}` : line;
}
