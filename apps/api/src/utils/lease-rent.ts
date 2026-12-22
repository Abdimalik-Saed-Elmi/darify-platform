/**
 * THE RENT OF A LEASE FOR ONE BILLING PERIOD, AFTER ITS DISCOUNT. Every rent the system invoices, schedules or
 * suggests comes from `leaseRentForPeriod`; nothing else takes a discount off.
 *
 *  - PERCENTAGE comes off each period's rent, each period rounded to the cent on its own.
 *  - FIXED is one amount for the whole lease. What is not yet given is spread over the periods of the term not yet
 *    invoiced; the last of them takes the rounding. After the term there is none. What the lease's Invoices already
 *    gave under a fixed discount (`discountGivenOn`) counts, so a discount added, changed or stretched halfway still
 *    adds up to the amount on the lease form.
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

/**
 * The lease's rent Invoices, as a fixed discount needs them: the rent periods each covers, and the fixed discount they
 * gave (`discountGivenOn`), in all and, when known, line by line.
 */
export type DiscountHistory = ReadonlyArray<{
  periods: ReadonlyArray<{ periodStart: Date; periodEnd: Date; discount?: number }>;
  discount: number;
  /** The lease's own Invoice (it names the lease): every line counts, whatever the term says now. */
  own?: boolean;
}>;

/**
 * What a rent line was billed under, written on it by the system: the period's full rent before any discount, and the
 * lease discount of the time. An Invoice's notes are for people; money reads these.
 */
export type BilledUnder = { fullRent?: number | null; discountType?: string | null; discountAmount?: number | null };

/** `BilledUnder` for a line whose full rent is `fullRent`, on `lease` as it is now. */
export function billedUnder(lease: Pick<RentedLease, "discountType" | "discountAmount">, fullRent: number): Required<BilledUnder> {
  const discounted = (lease.discountType === "FIXED" || lease.discountType === "PERCENTAGE") && (lease.discountAmount ?? 0) > 0;
  return {
    fullRent: toCents(fullRent) / 100,
    discountType: discounted ? lease.discountType! : "NONE",
    discountAmount: discounted ? lease.discountAmount! : 0,
  };
}

/**
 * The fixed discount a rent line gave: its full rent less the rent it charges now, never below 0. Only a line billed
 * under a fixed discount gives any; a line written without its full rent gives none.
 */
export function discountGivenOn(line: { amount: number } & BilledUnder): number {
  if (line.discountType !== "FIXED" || line.fullRent == null || !Number.isFinite(line.fullRent)) return 0;
  return Math.max(0, toCents(line.fullRent) - toCents(line.amount)) / 100;
}

/** A lease's term cut into slots: months, or weeks for a weekly lease; each slot's full rent in cents. */
function slotsOf(lease: RentedLease) {
  const start = dayOf(lease.startDate);
  const weekly = resolveBillingPeriodMonths(lease.billingPeriodMonths, lease.paymentFrequency) == null && String(lease.paymentFrequency) === "WEEKLY";
  const term = leaseTermMonths(lease);
  const days = (d: Date) => Math.round((dayOf(d).getTime() - start.getTime()) / DAY);
  // A week is known by the first lease day in it; a month by the calendar month it starts in.
  const slot = (d: Date) => (weekly ? Math.ceil(days(d) / 7) : calendarMonths(start, dayOf(d)));
  const termEnd = term ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + term, start.getUTCDate())) : null;
  return {
    weekly,
    slot,
    count: term && termEnd ? (weekly ? Math.ceil(days(termEnd) / 7) : term) : 0,
    rent: toCents(Number(lease.rentAmount) || 0),
    /** The slots a period from `from` to `to` (its last day) covers. */
    span: (from: Date, to: Date) => {
      const first = slot(from);
      const after = weekly ? Math.ceil((days(to) + 1) / 7) : calendarMonths(start, new Date(dayOf(to).getTime() + DAY));
      return [first, Math.max(first + 1, after)] as const;
    },
  };
}

/** The fixed discount, in cents, on the period covering slots [from, to). */
function fixedDiscount(lease: RentedLease, from: number, to: number, history: DiscountHistory): number {
  const slots = slotsOf(lease);
  if (!slots.count) return 0; // refused when the lease is saved; nothing to spread it over
  const total = Math.min(toCents(lease.discountAmount ?? 0), slots.count * slots.rent);
  const invoiced = new Set<number>();
  let given = 0;
  let latest: { slot: number; perSlot: number } | null = null;
  for (const inv of history) {
    // Every line of the lease's own Invoice counts, also one its term no longer covers (a start date moved later): the
    // discount it gave was this lease's. Of an Invoice that names no Lease, only a line of this lease's term counts: it
    // is read by every lease of its tenant on its Unit, and a line of another lease's months gave that lease's discount.
    const lines = inv.periods.map((p) => ({ p, span: slots.span(p.periodStart, p.periodEnd) }));
    const ours = inv.own ? lines : lines.filter(({ span: [a] }) => a >= 0 && a < slots.count);
    const lineByLine = inv.periods.some((p) => p.discount != null);
    const cents = lineByLine ? ours.reduce((sum, { p }) => sum + toCents(p.discount ?? 0), 0) : ours.length ? toCents(inv.discount) : 0;
    given += cents;
    let covered = 0;
    let last = -Infinity;
    for (const { span: [a, b] } of ours) {
      for (let i = a; i < b; i++) invoiced.add(i);
      covered += b - a;
      last = Math.max(last, b - 1);
    }
    if (cents > 0 && covered > 0 && (!latest || last > latest.slot)) latest = { slot: last, perSlot: Math.floor(cents / covered) };
  }
  const open: number[] = [];
  for (let i = 0; i < slots.count; i++) if (!invoiced.has(i)) open.push(i);
  const n = open.length;
  const left = Math.max(0, total - given);
  if (!n || !left) return 0;
  // The share the last Invoices gave, while the rest still comes out right; else an even spread of what is left.
  const keep = latest && latest.perSlot * n <= left && left < latest.perSlot * n + slots.count;
  const share = keep ? latest!.perSlot : Math.floor(left / n);
  const shares = open.map((_, j) => (j === n - 1 ? left - share * (n - 1) : share));
  // No slot takes more than its rent: what the last cannot take comes off the ones before it.
  for (let j = n - 1; j > 0; j--) {
    if (shares[j] > slots.rent) {
      shares[j - 1] += shares[j] - slots.rent;
      shares[j] = slots.rent;
    }
  }
  let cents = 0;
  open.forEach((slot, j) => {
    if (slot >= from && slot < to) cents += Math.min(shares[j], slots.rent);
  });
  return cents;
}

/**
 * The rent to charge for the period starting on `periodStart`. `billingMonths` is the length of that period in months
 * when it is not the lease's own (an invoice made by hand for another length).
 */
export function leaseRentForPeriod(lease: RentedLease, periodStart: Date, billingMonths?: number, history: DiscountHistory = []): LeaseRent {
  const fullRent = billingMonths ? periodRentAmount(Math.max(0, Number(lease.rentAmount) || 0), billingMonths) : resolveLeasePeriodRent(lease);
  const none = { fullRent, discount: 0, rent: fullRent };
  if (!(fullRent > 0) || !((lease.discountAmount ?? 0) > 0)) return none;

  const full = toCents(fullRent);
  let rent: number;
  if (lease.discountType === "PERCENTAGE") rent = toCents((fullRent * (100 - (lease.discountAmount ?? 0))) / 100);
  else if (lease.discountType === "FIXED") {
    const slots = slotsOf(lease);
    const months = billingMonths ?? resolveBillingPeriodMonths(lease.billingPeriodMonths, lease.paymentFrequency);
    const from = slots.slot(periodStart);
    rent = full - fixedDiscount(lease, from, from + (slots.weekly ? 1 : (months ?? 1)), history);
  } else return none;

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
  history: DiscountHistory = [],
): string | undefined {
  const pricedAt = (months?: number) => periods.map((p) => ({ amount: p.amount, ...leaseRentForPeriod(lease, p.periodStart, months, history) }));
  const isCharged = (priced: ReturnType<typeof pricedAt>) => priced.every((r) => toCents(r.amount) === toCents(r.rent));
  const own = pricedAt();
  const rents = isCharged(own) ? own : pricedAt(billingMonths);
  const sum = (pick: (r: (typeof rents)[number]) => number) => (rents.reduce((s, r) => s + toCents(pick(r)), 0) / 100).toFixed(2);
  if (!isCharged(rents) || !rents.some((r) => r.discount > 0)) return notes ?? undefined;
  const percent = lease.discountType === "PERCENTAGE" ? ` (${lease.discountAmount}%)` : "";
  const line = `Full rent ${sum((r) => r.fullRent)}, lease discount${percent} ${sum((r) => r.discount)}, rent charged ${sum((r) => r.rent)}.`;
  return notes ? `${notes}\n${line}` : line;
}
