/**
 * The PM Reservation as an explicit state machine (pure, no Prisma). Brief 14 D, round 10 R10-D1 (a):
 * a new record beside the Lease, by pattern of the sales Deal (src/business/sales/deal-rules.ts), never
 * by import (ADR-041(c): pm does not read sales).
 *
 *   HELD --refund-->  REFUNDED
 *   HELD --convert--> CONVERTED   (brief 15 C, R10-R5 (a): onto the reserving Person's own Lease)
 *   HELD --forfeit--> FORFEITED   (brief 15 C, R10-R6 (a): owed to the Unit's owners, never income)
 *
 * HELD is where every Reservation starts: the holding deposit is received as the record is made
 * (R10-D8: every reservation carries a deposit). It holds the Unit from `holdFrom` (the intended
 * move-in date, R10-R1 (a)) to `holdUntil`, both inclusive. The three exits are terminal; only HELD is
 * in the native one-per-Unit index.
 *
 * A transition is only ever requested, by name, by a person. Nothing is inferred from a date or
 * another record: when the hold-until day passes the record stays HELD and merely stops holding the
 * Unit (R10-D3 (b)); the money then waits for a person to refund it. The move is a compare-and-set on
 * the state it was read in (reservation.service.ts), so two writers can never both move one record.
 */
import { businessDateOf, DEFAULT_COMPANY_TIMEZONE, resolveCompanyTimeZone } from "@/utils/business-timezone";
import { fromMinor, toMinor } from "@/lib/money-minor";

export const RESERVATION_STATES = ["HELD", "REFUNDED", "CONVERTED", "FORFEITED"] as const;
export type ReservationState = (typeof RESERVATION_STATES)[number];

/** States a Reservation can no longer leave. */
export const TERMINAL_RESERVATION_STATES: readonly ReservationState[] = ["REFUNDED", "CONVERTED", "FORFEITED"];

/** What happens to the held deposit on entering a state. */
export type DepositEffect = "NONE" | "RECEIVE" | "REFUND" | "TRANSFER" | "FORFEIT";

/** Every legal move, and what it does to the deposit. Anything not listed is refused. */
export const RESERVATION_TRANSITIONS: Readonly<Record<ReservationState, Partial<Record<ReservationState, DepositEffect>>>> = {
  HELD: { REFUNDED: "REFUND", CONVERTED: "TRANSFER", FORFEITED: "FORFEIT" },
  REFUNDED: {},
  CONVERTED: {},
  FORFEITED: {},
};

/** A move the state machine does not allow (the API answers 409). */
export class IllegalReservationTransition extends Error {
  readonly statusCode = 409;
  constructor(
    readonly from: ReservationState,
    readonly to: ReservationState,
  ) {
    super(
      TERMINAL_RESERVATION_STATES.includes(from)
        ? `The reservation is ${label(from)} and can no longer change`
        : `A reservation that is ${label(from)} cannot move to ${label(to)}`,
    );
    this.name = "IllegalReservationTransition";
  }
}

/** A rule the user broke (the API answers 400). */
export class ReservationRuleError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "ReservationRuleError";
  }
}

export function label(state: ReservationState): string {
  return state.toLowerCase().replace(/_/g, " ");
}

export function isReservationState(v: unknown): v is ReservationState {
  return typeof v === "string" && (RESERVATION_STATES as readonly string[]).includes(v);
}

/** The deposit effect of `from -> to`, or throws IllegalReservationTransition. */
export function assertTransition(from: ReservationState, to: ReservationState): DepositEffect {
  const effect = RESERVATION_TRANSITIONS[from]?.[to];
  if (!effect) throw new IllegalReservationTransition(from, to);
  return effect;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The business date of a transition: given, or now. It may not be before the Reservation's last
 * transition (the history reads in order) nor more than a day in the future.
 */
export function transitionDate(input: { occurredAt?: Date | string | null; lastChangedAt?: Date | null; now: Date }): Date {
  const raw = input.occurredAt ?? input.now;
  const at = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(at.getTime())) throw new ReservationRuleError("The date of the change is not a valid date");
  if (at.getTime() > input.now.getTime() + DAY_MS) throw new ReservationRuleError("A reservation change cannot be dated in the future");
  if (input.lastChangedAt && at.getTime() < input.lastChangedAt.getTime()) {
    throw new ReservationRuleError("A reservation change cannot be dated before the reservation's previous change");
  }
  return at;
}

/**
 * The largest amount in minor units a reservation holds: its columns are 32-bit integers (deposit_minor and the
 * others), so this is the most one can store, 21,474,836.47. R10-D8 sets no business limit below it.
 */
export const MAX_RESERVATION_MINOR = 2_147_483_647;

/** A whole, positive amount in minor units (cents), at most MAX_RESERVATION_MINOR, or throws. R10-D8: required, more than zero. */
export function positiveMinor(value: unknown, what: string): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) {
    throw new ReservationRuleError(`${what} must be a whole, positive amount in minor units (cents)`);
  }
  if (n > MAX_RESERVATION_MINOR) {
    throw new ReservationRuleError(`${what} cannot be more than 21,474,836.47 (2,147,483,647 minor units)`);
  }
  return n;
}

/**
 * Minor units -> the major-unit amount the books store. One implementation, in the kernel's money
 * module: there were three of these (here, sales, books), which is how two of them drift.
 */
export function minorToMajor(minor: number): number {
  return fromMinor(minor);
}

/** A PM Float amount (major units) -> integer minor units, rounded once (ADR-010). Negative reads as 0. */
export function majorToMinor(major: number | null | undefined): number {
  const minor = toMinor(major);
  return minor > 0 ? minor : 0;
}

// ------------------------------------------------------------------ days

/** UTC midnight of the calendar date a Date falls on, read in UTC (the frame core and assoc store dates in). */
export function utcDayOf(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** The default zone (round 10 R10-G1/R10-R8): re-exported from the one resolver, business-timezone.ts. */
export { DEFAULT_COMPANY_TIMEZONE };

/**
 * "Today" for a Company: the calendar day `now` falls on in the Company's time zone (round 10 item G:
 * `Company.timezone`, through Brief 15 A's single resolver `resolveCompanyTimeZone`, whose
 * Africa/Mogadishu fallback is a logged guard), as UTC midnight of that date, so it compares with
 * `holdUntil` and lease dates stored the same way.
 */
export function companyToday(now: Date, timezone: string | null | undefined): Date {
  return businessDateOf(now, resolveCompanyTimeZone(timezone));
}

/** A "YYYY-MM-DD" string or a Date, taken as a calendar date and stored as UTC midnight; or throws. */
function parseCalendarDay(value: unknown, what: string): Date {
  let day: Date;
  if (value instanceof Date) {
    day = utcDayOf(value);
  } else if (typeof value === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    const parsed = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : new Date(value);
    if (Number.isNaN(parsed.getTime())) throw new ReservationRuleError(`The ${what} is not a valid date`);
    if (m && (parsed.getUTCMonth() !== Number(m[2]) - 1 || parsed.getUTCDate() !== Number(m[3]))) {
      throw new ReservationRuleError(`The ${what} is not a valid date`);
    }
    day = utcDayOf(parsed);
  } else {
    throw new ReservationRuleError(`The ${what} is not a valid date`);
  }
  return day;
}

/**
 * The hold-until date as the record stores it: a calendar date at UTC midnight. Required (R10-D3), and
 * not before today, or there is nothing to hold.
 */
export function parseHoldUntil(value: unknown, today: Date): Date {
  if (value === undefined || value === null || value === "") throw new ReservationRuleError("Give the date the unit is held until");
  const day = parseCalendarDay(value, "hold-until date");
  if (day.getTime() < today.getTime()) throw new ReservationRuleError("The hold-until date cannot be before today");
  return day;
}

/**
 * Brief 15 C (R10-R1 (a)): the held range, the intended move-in date (`holdFrom`) to the hold-until
 * date, both calendar days and both inclusive. The move-in date is required, not before today, and not
 * after the hold-until date.
 */
export function parseHoldDates(input: { holdFrom: unknown; holdUntil: unknown }, today: Date): { holdFrom: Date; holdUntil: Date } {
  if (input.holdFrom === undefined || input.holdFrom === null || input.holdFrom === "") throw new ReservationRuleError("Give the move-in date the unit is held from");
  const holdFrom = parseCalendarDay(input.holdFrom, "move-in date");
  if (holdFrom.getTime() < today.getTime()) throw new ReservationRuleError("The move-in date cannot be before today");
  const holdUntil = parseHoldUntil(input.holdUntil, today);
  if (holdUntil.getTime() < holdFrom.getTime()) throw new ReservationRuleError("The hold-until date cannot be before the move-in date");
  return { holdFrom, holdUntil };
}

/** The last day a Lease runs (inclusive), as R10-R1 (a) reads it: `moveOutDate ?? endDate`; null is open-ended. */
export function leaseLastDay(lease: { endDate?: Date | null; moveOutDate?: Date | null }): Date | null {
  const end = lease.moveOutDate ?? lease.endDate ?? null;
  return end ? utcDayOf(end) : null;
}

/** Whether two calendar-day ranges share a day. Both ends inclusive; a null end runs for ever. */
export function daysOverlap(a: { from: Date; to: Date | null }, b: { from: Date; to: Date | null }): boolean {
  const aFrom = utcDayOf(a.from).getTime();
  const bFrom = utcDayOf(b.from).getTime();
  const aTo = a.to ? utcDayOf(a.to).getTime() : Number.POSITIVE_INFINITY;
  const bTo = b.to ? utcDayOf(b.to).getTime() : Number.POSITIVE_INFINITY;
  return aFrom <= bTo && bFrom <= aTo;
}

/**
 * Whether a Reservation holds its Unit on `today`: it is HELD and its hold-until day has not passed
 * (the hold covers the hold-until day itself). Derived, never stored, like Occupancy: at the date the
 * record does not change, it simply stops holding (R10-D3 (b)).
 */
export function isHoldLive(reservation: { state: string; holdUntil: Date }, today: Date): boolean {
  return reservation.state === "HELD" && utcDayOf(reservation.holdUntil).getTime() >= utcDayOf(today).getTime();
}

/**
 * Whether a live hold refuses a Lease (R10-D2; brief 15 C, R10-R1 (a)): the Lease is for someone other
 * than the reserving Person, and its days (start to `moveOutDate ?? endDate`; open-ended runs for ever)
 * share a day with the held range, `holdFrom` to `holdUntil`. So a sitting tenant's Lease that ends
 * before the move-in date is not refused, and extending it into the held range is. A Lease whose
 * parties include the reserving Person is that person's own and is never refused by their hold (its
 * deposit transfer is the explicit conversion, R10-R5 (a)).
 */
export function holdRefusesLease(
  reservation: { state: string; holdFrom: Date; holdUntil: Date; personId: string },
  lease: { startDate: Date; lastDay: Date | null; personIds: readonly (string | null | undefined)[] },
  today: Date,
): boolean {
  if (!isHoldLive(reservation, today)) return false;
  if (lease.personIds.some((p) => !!p && p === reservation.personId)) return false;
  return daysOverlap({ from: lease.startDate, to: lease.lastDay }, { from: reservation.holdFrom, to: reservation.holdUntil });
}

/**
 * Brief 15 C (R10-R4 (a)): what a conversion does with the holding deposit, in minor units.
 * - Up to the deposit still due on the Lease's deposit Invoice is transferred (one non-cash Payment).
 * - Any excess is refunded; the ruling forbids refunding and re-taking the transferred part, not the surplus.
 * - A shortfall stays due on the deposit Invoice.
 * A Lease with no deposit due takes no transfer: the whole holding deposit is the excess.
 */
export function planConversion(input: { depositMinor: number; depositDueMinor: number }): { transferMinor: number; excessMinor: number; shortfallMinor: number } {
  const due = Math.max(0, Math.round(input.depositDueMinor));
  const transferMinor = Math.min(input.depositMinor, due);
  return { transferMinor, excessMinor: input.depositMinor - transferMinor, shortfallMinor: due - transferMinor };
}

/**
 * The refusal a Unit answers a new reservation with while an earlier HELD reservation's deposit is
 * still held, after its hold-until day (ledger review F2): the native index allows one HELD record
 * per Unit, so the old deposit is refunded first. Leases are not refused by a lapsed hold.
 */
export class UnitHasHeldDeposit extends ReservationRuleError {
  constructor(readonly reservationId: string | null, holdUntil: Date | null) {
    super(
      holdUntil
        ? `The unit's earlier reservation (held until ${utcDayOf(holdUntil).toISOString().slice(0, 10)}) still holds its deposit; refund it before reserving the unit again`
        : "The unit already carries a held reservation; refund it before reserving the unit again",
    );
    this.name = "UnitHasHeldDeposit";
  }
}

const iso = (d: Date) => utcDayOf(d).toISOString().slice(0, 10);

/** The refusal a held Unit answers a Lease (or another reservation) with (the API answers 400, as the Lease's "already has an active lease"). */
export class UnitHeldByReservation extends ReservationRuleError {
  constructor(readonly reservationId: string, holdFrom: Date, holdUntil: Date) {
    super(`The unit is reserved for someone else from ${iso(holdFrom)} until ${iso(holdUntil)}; it is not available to another person on those dates`);
    this.name = "UnitHeldByReservation";
  }
}

/**
 * Brief 15 C (R10-R1 (a), the R10-D2 ruling): a reservation whose dates overlap an ACTIVE Lease on the
 * Unit is refused. The Lease runs to `moveOutDate ?? endDate`; an open-ended one always overlaps.
 * PENDING Leases are outside this test (R10-D1 (a) stands).
 */
export class UnitLetOnHoldDates extends ReservationRuleError {
  constructor(readonly leaseId: string, lastDay: Date | null) {
    super(
      lastDay
        ? `The unit is let until ${iso(lastDay)}; a reservation's move-in date must come after the current lease ends`
        : "The unit is let on a lease with no end date; give the lease an end date before reserving the unit",
    );
    this.name = "UnitLetOnHoldDates";
  }
}
