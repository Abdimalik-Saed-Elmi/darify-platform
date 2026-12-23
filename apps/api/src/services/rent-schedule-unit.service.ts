import type { Prisma } from "@prisma/client";
import { assertUnitsInPm } from "@/business/pm/pm-unit-scope";
import { claimOwnerChargeUnit } from "@/services/owner-charge.service";
import { utcDayOf } from "@/business/pm/reservation/reservation-rules";

/**
 * Ruling C (the owner, 14 November 2026):
 *
 *   "A hand-made rent schedule on a flat not in Property Management — refuse it. Yes. Same rule,
 *    same refusal sentence as a lease. A rule a lease respects but a hand-made schedule walks
 *    around is not a rule, it is a suggestion with a published workaround."
 *
 * A rent schedule row is the plan to charge rent for one period. Typed in by hand it is a new
 * obligation on the Unit, made today, for days of its own choosing — the one door left open after
 * a lease is refused. It is now refused by the same predicate, by the same name
 * (`UNIT_NOT_IN_PROPERTY_MANAGEMENT`, 409), and in the same words.
 *
 * THE DAYS. A lease is judged on the days it runs. A schedule row is judged on **the days of its
 * own period**: in force on `periodStartDate` and still in force on `periodEndDate`, both as
 * UTC-midnight day labels, exactly as `leaseDays` is built. Never today: a row typed in late for
 * an earlier month is judged on the month it is for.
 *
 * A Building with no Property Management period is untouched, as everywhere else.
 *
 * WHAT THIS DOES NOT TOUCH, and why:
 *
 *  - **Regenerating a lease's schedule** is not judged here. Those rows are the lease's own, and
 *    the lease was judged over its days when it was made and again whenever its dates were edited.
 *    Judging them again would be ruling J's mistake in the other direction: refusing the paperwork
 *    of a letting that is already running.
 *  - **Editing a row that does not move its period** is not judged either. Nothing moves into days
 *    outside Property Management, and a status or a note is not a charge.
 *
 * A JUDGEMENT THE OWNER MAY WANT TO REVERSE, named rather than hidden. Ruling J let an invoice
 * trust a running lease, "narrowly… do not widen it beyond that". A hand-made schedule row on a
 * running lease is NOT given that exception here, because ruling C is about the row that invents a
 * new charge and J is about the document that bills one already owed. If he wants the exception
 * here too, it is the same helper and one call: see `leaseAlreadyAllowedCovers` in
 * `rent-invoice-unit.service.ts`.
 */
export function assertRentScheduleUnitInPm(
  db: unknown,
  companyId: string,
  unitId: string,
  period: { start: Date; end: Date },
): Promise<void> {
  return assertUnitsInPm(db, {
    companyId,
    unitIds: [unitId],
    on: utcDayOf(period.start),
    through: utcDayOf(period.end),
    sentence: (who) =>
      `${who.subject} ${who.verb} not in Property Management for the days of this rent period, so a rent schedule cannot be made on it here. ` +
      `Add the unit to Property Management on its building's page for those days first. Nothing was changed.`,
  });
}

/**
 * Inside the transaction that writes the row (Brief 19's rule): claim the Unit's letting guard,
 * then read the rule with `tx`, so this row and a change to the Building's Property Management
 * period cannot both commit on a stale view of each other.
 *
 * `claimOwnerChargeUnit` is the Unit's letting-guard claim; it is named for the caller it was
 * written for, not for anything about owners, and the hand-entered rent payment (ruling G) makes
 * the same one. A Building with no period writes nothing.
 */
export async function guardRentScheduleUnit(
  tx: Prisma.TransactionClient,
  args: { companyId: string; unitId: string; period: { start: Date; end: Date } },
): Promise<void> {
  await claimOwnerChargeUnit(tx, args.companyId, args.unitId);
  await assertRentScheduleUnitInPm(tx, args.companyId, args.unitId, args.period);
}

/**
 * Whether an edit MOVES the period a row is for. Only a move is judged: a row whose days do not
 * change cannot move into days outside Property Management, and a status or a note is not a
 * charge. Compared as day labels, so a time of day is never the difference.
 */
export function rentSchedulePeriodMoved(
  before: { periodStartDate: Date; periodEndDate: Date },
  after: { periodStartDate?: Date; periodEndDate?: Date },
): boolean {
  const start = after.periodStartDate ?? before.periodStartDate;
  const end = after.periodEndDate ?? before.periodEndDate;
  return (
    utcDayOf(start).getTime() !== utcDayOf(before.periodStartDate).getTime() ||
    utcDayOf(end).getTime() !== utcDayOf(before.periodEndDate).getTime()
  );
}
