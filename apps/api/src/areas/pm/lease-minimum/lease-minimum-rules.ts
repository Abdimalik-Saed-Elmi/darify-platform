/**
 * The minimum lease term (pure, no Prisma). Brief 14 D, round 10 R10-D9 (a) and D10; brief 15 C,
 * R10-R7 (a): **the shortest lease, in whole months; rent is billed monthly.**
 *
 * A Company setting (CompanySettings.minimumLeaseLength, in months), default one month, checked on a
 * Lease's dates only: a Lease with an end date must run at least the minimum from its start date. An
 * open-ended Lease (no end date) has nothing to check. There is no DAYS unit: leases are whole months,
 * and daily letting is a Phase 1 item (R10-D9); this setting does not give it. It applies to new
 * Leases and to a renewal (a date change on an existing Lease: ADR-012 reads an extension as
 * LEASE_RENEWED); a Lease whose dates are not being set is never re-checked (D10).
 *
 * Dates are compared as UTC calendar days, the frame "YYYY-MM-DD" bodies arrive in (z.coerce.date),
 * so the check does not move with the process zone. The end date is inclusive, as the Lease's own
 * periods are (utils/lease-period.ts: a period ends the day before the next starts).
 */

/** The one unit the minimum is measured in (R10-R7 (a)). Kept in the API answer so a screen can say it. */
export const LEASE_MINIMUM_UNIT = "MONTHS" as const;

/** How a screen describes the setting (R10-R7 (a), the owner's wording of R10-D9). */
export const LEASE_MINIMUM_DESCRIPTION = "The shortest lease, in whole months; rent is billed monthly.";

export type LeaseMinimum = { months: number };

/** One month: what the system has always implied (every month field is min(1)). */
export const DEFAULT_LEASE_MINIMUM: LeaseMinimum = { months: 1 };

/** The largest setting the screen may save: ten years. */
export const MAX_LEASE_MINIMUM_MONTHS = 120;

/** A rule the user broke (the API answers 400, as the Lease's other refusals). */
export class LeaseMinimumError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "LeaseMinimumError";
  }
}

const wholeMonths = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_LEASE_MINIMUM_MONTHS;

/** A stored setting, read defensively: anything unreadable is the default. */
export function leaseMinimumFrom(row: { minimumLeaseLength?: number | null } | null | undefined): LeaseMinimum {
  const n = row?.minimumLeaseLength;
  return wholeMonths(n) ? { months: n } : DEFAULT_LEASE_MINIMUM;
}

/**
 * Validates a setting the screen submits: a whole number of months, 1 to 120. A unit, if sent, must
 * be MONTHS; anything else (DAYS above all) is refused, because the setting cannot give daily letting.
 */
export function validateLeaseMinimum(input: { length: unknown; unit?: unknown }): LeaseMinimum {
  if (input.unit !== undefined && input.unit !== null && input.unit !== LEASE_MINIMUM_UNIT) {
    throw new LeaseMinimumError("The minimum lease is set in whole months; rent is billed monthly, and daily letting is not available");
  }
  const n = typeof input.length === "string" && input.length.trim() !== "" ? Number(input.length) : input.length;
  if (!wholeMonths(n)) {
    throw new LeaseMinimumError(`minimumLeaseLength must be a whole number of months between 1 and ${MAX_LEASE_MINIMUM_MONTHS}`);
  }
  return { months: n };
}

const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const DAY_MS = 24 * 60 * 60 * 1000;

/** The earliest end date (inclusive) a term starting on `start` may have under `minimum`. */
export function earliestEndFor(start: Date, minimum: LeaseMinimum): Date {
  const s = utcDay(start);
  // `months` months on, then the day before: the end of the last whole month (as leaseAnchoredPeriod).
  const next = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + minimum.months, s.getUTCDate()));
  // A start on the 31st rolls into the next month in Date.UTC; clamp to the month's last day first.
  if (next.getUTCDate() !== s.getUTCDate()) next.setUTCDate(0);
  return new Date(next.getTime() - DAY_MS);
}

export function describeLeaseMinimum(minimum: LeaseMinimum): string {
  return `${minimum.months} month${minimum.months === 1 ? "" : "s"}`;
}

/**
 * Refuses a term shorter than the minimum. Nothing to check without an end date. The start date must
 * be a date; an end before the start is already refused as a term of nothing.
 */
export function assertLeaseMeetsMinimum(term: { startDate: Date; endDate?: Date | null }, minimum: LeaseMinimum): void {
  if (!term.endDate) return;
  const start = utcDay(term.startDate);
  const end = utcDay(term.endDate);
  const earliest = earliestEndFor(start, minimum);
  if (end.getTime() < earliest.getTime()) {
    throw new LeaseMinimumError(
      `The lease is shorter than the company's minimum of ${describeLeaseMinimum(minimum)}: a lease from ${start.toISOString().slice(0, 10)} must end on or after ${earliest.toISOString().slice(0, 10)}`,
    );
  }
}
