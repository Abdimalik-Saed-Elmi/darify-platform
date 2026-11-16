/**
 * MONEY IN MINOR UNITS — one module, because there were three (the owner's ruling of 16 November
 * 2026, and ADR-010's reason).
 *
 * ADR-010 put money in minor units — integers — so that arithmetic is exact. It names `assoc`,
 * `sales` and `books`. Platform billing was outside its letter and `Float`, which cost a cent on a
 * 9.99 plan at 50% off (9.995 is not representable, so the rounding goes down) and tens of cents on
 * the dashboard's revenue total, which is a sum of per-company figures. Measured: 427 of 25,920
 * realistic cases differ, never by more than a cent; 46 cents over a thousand companies.
 *
 * Before this module there were THREE `minorToMajor` implementations — `pm/reservation-rules.ts`,
 * `sales/deal-rules.ts`, `services/books/levy-posting-plans.ts` — which is three copies of the same
 * arithmetic and how two of them drift. They now call this.
 *
 * It lives in the kernel because money is kernel's (the area rules: "the machinery with no business
 * meaning: the Prisma client, the logger, the error types, company context, the audit writer, the
 * storage client, money"). Every area may read kernel, so nothing crosses a line to use it.
 *
 * THE RULES OF THIS MODULE
 *
 *   1. Every amount it returns is an integer number of minor units. There is no "roughly".
 *   2. Nothing here takes a Float and pretends: `toMinor` rounds ONCE, at the boundary, and that
 *      rounding is the only one in a calculation.
 *   3. Percentages are applied to integers, half-up, so 50% of 999 is 500 rather than 499.4999…
 *   4. Money never goes below zero by arithmetic: a discount larger than a bill makes it nothing,
 *      which is a rule the owner stated and not a convenience.
 */

/** A whole number of minor units. Negative is allowed: a reversal is money too. */
export type Minor = number;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

/**
 * Minor units -> the major-unit number a screen or an API response carries. Exact for any safe
 * integer of cents, because dividing an integer by 100 and rounding to 2dp is exact.
 */
export function fromMinor(minor: Minor): number {
  if (!Number.isFinite(minor)) throw new MoneyError("A minor-unit amount must be a finite number");
  return Math.round(minor) / 100;
}

/**
 * A major-unit amount from outside -> minor units, rounded ONCE. This is the only place a Float
 * becomes money, and after it every step is exact. `null`/`undefined`/not-a-number read as 0.
 */
export function toMinor(major: number | string | null | undefined): Minor {
  const n = typeof major === "string" ? Number(major) : (major ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

/** Assert and return a whole, non-negative minor amount; the message names the field for a person. */
export function requireMinor(value: unknown, what: string): Minor {
  const n = typeof value === "string" ? Number(value) : (value as number);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
    throw new MoneyError(`${what} must be a whole, positive amount in minor units`);
  }
  return n;
}

/** Add. Named, because `a + b` on money is the thing that was wrong when either side was a Float. */
export function addMinor(...amounts: Minor[]): Minor {
  return amounts.reduce((total, n) => total + Math.round(n), 0);
}

/** Multiply by a whole count — a per-building rate by the buildings over an allowance. */
export function timesMinor(amount: Minor, count: number): Minor {
  if (!Number.isInteger(count)) throw new MoneyError("A money amount is multiplied by a whole count");
  return Math.round(amount) * count;
}

/**
 * Take a percentage off, half-up, on integers. 50% of 999 is 500: the Float path gave 499.4999…,
 * which rounded DOWN to 499 and is the cent this whole exercise is about.
 *
 * A percentage over 100 takes everything and no more; a negative one takes nothing.
 */
export function lessPercent(amount: Minor, percent: number): Minor {
  if (!Number.isFinite(percent) || percent <= 0) return Math.round(amount);
  const pct = Math.min(percent, 100);
  const kept = Math.round((Math.round(amount) * (100 - pct)) / 100);
  return kept;
}

/** Take an amount off, never below nothing. */
export function lessMinor(amount: Minor, off: Minor): Minor {
  return Math.max(0, Math.round(amount) - Math.round(off));
}

/** Sum a column of money. Exact, however long the column. */
export function sumMinor(amounts: Minor[]): Minor {
  return amounts.reduce((total, n) => total + Math.round(n), 0);
}
