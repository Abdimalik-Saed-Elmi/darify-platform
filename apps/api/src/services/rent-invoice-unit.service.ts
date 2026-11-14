import type { Prisma } from "@prisma/client";
import { assertUnitsInPm } from "@/areas/pm/pm-unit-scope";
import { utcDayOf } from "@/areas/pm/reservation/reservation-rules";
import { claimOwnerChargeUnit } from "@/services/owner-charge.service";

/**
 * Brief 20, the third door of ruling G: the hand-made tenant rent Invoice. Its rent is held for the
 * Unit's owner when it is issued and, once paid, takes the Service Fee, so, like a lease, it is
 * refused by name, `UNIT_NOT_IN_PROPERTY_MANAGEMENT` (409), when the Unit is outside Property
 * Management in a Building that has a Property Management period. A Building with no period is
 * untouched.
 *
 * The days are the Invoice's OWN: its first day to its last (`periodStartDate` to `periodEndDate`,
 * inclusive), the days the rent is for, as a lease is judged on its days and not on the day it is typed
 * in. The role must be in force on the first day and still on the last.
 *
 * Only an Invoice that carries rent is judged; the caller asks only then. A deposit-only or
 * utility-only Invoice carries no owner rent.
 */
export function assertRentInvoiceUnitInPm(db: unknown, companyId: string, unitId: string, period: { start: Date; end: Date }): Promise<void> {
  return assertUnitsInPm(db, {
    companyId,
    unitIds: [unitId],
    on: utcDayOf(period.start),
    through: utcDayOf(period.end),
    sentence: (who) =>
      `${who.subject} ${who.verb} not in Property Management for the days of this invoice, so rent cannot be invoiced on it. ` +
      `Add the unit to Property Management on its building's page for those days first. Nothing was changed.`,
  });
}

/**
 * Inside the transaction that writes the Invoice (Brief 19's rule): claim the Unit's letting guard,
 * then read the rule with `tx`. Only a Unit in a Building with a period writes anything.
 */
export async function guardRentInvoiceUnit(
  tx: Prisma.TransactionClient,
  args: { companyId: string; unitId: string; periodStartDate: Date; periodEndDate: Date },
): Promise<void> {
  await claimOwnerChargeUnit(tx, args.companyId, args.unitId);
  await assertRentInvoiceUnitInPm(tx, args.companyId, args.unitId, { start: args.periodStartDate, end: args.periodEndDate });
}
