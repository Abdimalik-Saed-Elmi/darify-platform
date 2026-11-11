/**
 * The minimum lease term (pure, no Prisma). Brief 14 D, round 10 R10-D9 (a) and D10.
 *
 * A Company setting (CompanySettings.minimumLeaseLength / minimumLeaseUnit), default one month,
 * checked on a Lease's dates only: a Lease with an end date must run at least the minimum from its
 * start date. An open-ended Lease (no end date) has nothing to check. Billing stays monthly; daily
 * letting (R10-D9 (b)) is not built. It applies to new Leases and to a renewal (a date change on an
 * existing Lease: ADR-012 reads an extension as LEASE_RENEWED); a Lease whose dates are not being set
 * is never re-checked (D10).
 *
 * Dates are compared as UTC calendar days, the frame "YYYY-MM-DD" bodies arrive in (z.coerce.date),
 * so the check does not move with the process zone. The end date is inclusive, as the Lease's own
 * periods are (utils/lease-period.ts: a period ends the day before the next starts).
 */
export const LEASE_MINIMUM_UNITS = ["MONTHS", "DAYS"] as const;
export type LeaseMinimumUnit = (typeof LEASE_MINIMUM_UNITS)[number];

export type LeaseMinimum = { length: number; unit: LeaseMinimumUnit };

/** One month: what the system has always implied (every month field is min(1)). */
export const DEFAULT_LEASE_MINIMUM: LeaseMinimum = { length: 1, unit: "MONTHS" };

/** The largest settings the screen may save: ten years either way. */
export const MAX_LEASE_MINIMUM: Readonly<Record<LeaseMinimumUnit, number>> = { MONTHS: 120, DAYS: 3660 };

/** A rule the user broke (the API answers 400, as the Lease's other refusals). */
export class LeaseMinimumError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "LeaseMinimumError";
  }
}

export function isLeaseMinimumUnit(v: unknown): v is LeaseMinimumUnit {
  return typeof v === "string" && (LEASE_MINIMUM_UNITS as readonly string[]).includes(v);
}

/** A stored or submitted setting, read defensively: anything unreadable is the default. */
export function leaseMinimumFrom(row: { minimumLeaseLength?: number | null; minimumLeaseUnit?: string | null } | null | undefined): LeaseMinimum {
  if (!row) return DEFAULT_LEASE_MINIMUM;
  const unit = isLeaseMinimumUnit(row.minimumLeaseUnit) ? row.minimumLeaseUnit : DEFAULT_LEASE_MINIMUM.unit;
  const length = typeof row.minimumLeaseLength === "number" && Number.isInteger(row.minimumLeaseLength) && row.minimumLeaseLength >= 1 ? row.minimumLeaseLength : DEFAULT_LEASE_MINIMUM.length;
  return { length, unit };
}

/** Validates a setting the screen submits. */
export function validateLeaseMinimum(input: { length: unknown; unit: unknown }): LeaseMinimum {
  if (!isLeaseMinimumUnit(input.unit)) throw new LeaseMinimumError(`minimumLeaseUnit must be one of ${LEASE_MINIMUM_UNITS.join(", ")}`);
  const n = typeof input.length === "string" && input.length.trim() !== "" ? Number(input.length) : input.length;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_LEASE_MINIMUM[input.unit]) {
    throw new LeaseMinimumError(`minimumLeaseLength must be a whole number between 1 and ${MAX_LEASE_MINIMUM[input.unit]} ${input.unit.toLowerCase()}`);
  }
  return { length: n, unit: input.unit };
}

const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const DAY_MS = 24 * 60 * 60 * 1000;

/** The earliest end date (inclusive) a term starting on `start` may have under `minimum`. */
export function earliestEndFor(start: Date, minimum: LeaseMinimum): Date {
  const s = utcDay(start);
  if (minimum.unit === "DAYS") return new Date(s.getTime() + (minimum.length - 1) * DAY_MS);
  // `length` months on, then the day before: the end of the last whole month (as leaseAnchoredPeriod).
  const next = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + minimum.length, s.getUTCDate()));
  // A start on the 31st rolls into the next month in Date.UTC; clamp to the month's last day first.
  if (next.getUTCDate() !== s.getUTCDate()) next.setUTCDate(0);
  return new Date(next.getTime() - DAY_MS);
}

export function describeLeaseMinimum(minimum: LeaseMinimum): string {
  const unit = minimum.unit === "DAYS" ? "day" : "month";
  return `${minimum.length} ${unit}${minimum.length === 1 ? "" : "s"}`;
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
