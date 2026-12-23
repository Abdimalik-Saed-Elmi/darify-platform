import type { Prisma } from "@prisma/client";
import { assertUnitsInPm, unitIdsOutsidePm, unitRoleBeganOn, UnitNotInPropertyManagementError } from "@/business/pm/pm-unit-scope";
import { utcDayOf } from "@/business/pm/reservation/reservation-rules";
import { claimOwnerChargeUnit } from "@/services/owner-charge.service";
import logger from "@/utils/logger";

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
 * Ruling J (the owner: "let an invoice trust a running lease the way a payment trusts its invoice").
 * The automatic makers bill a lease that is still running after its unit's role has ended (the service
 * was agreed when the lease began, so the fee is owed); a hand-made invoice does the same, and nothing
 * more. An invoice raised against a lease the system already allowed is not refused for days after the
 * unit left the role. "A lease the system already allowed" is, all of:
 *   - the lease is the INVOICE'S OWN unit's and the Company's, not deleted, not archived, and ACTIVE or
 *     PENDING: the statuses the bulk run bills (bulk-invoice-generate.service.ts) and the ones the
 *     detach guards count as "let" (building-attachment.service.ts `lettingsOnUnits`);
 *   - it BEGAN while the unit held the role (the unit was in on the lease's first day): a lease that
 *     began outside the role was never agreed, and is refused as before. A lease cannot be written so
 *     today (lease.service judges its days), but one can exist from before the building was ticked in,
 *     or under a role dated after the lease began, so this is a live check and not only a guard on
 *     future data;
 *   - the lease's own days cover EVERY day of the invoice: from its first day, to its `endDate` (the day
 *     the rent run bills to; open-ended when none). An invoice that begins before the lease or runs past
 *     its end is not covered at all and is judged by the role, as before.
 * The role is read first and only a refusal is looked at again, so a building with no period, and an
 * invoice inside the role, are untouched. Reads only.
 *
 * Plainly: the state this lifts cannot arise through the supported routes today, so this is
 * defensive, like the payment guard (rent-payment-unit.service.ts), and it does not fire daily. A
 * role ends only in building-attachment.service.ts (endPmBuilding, changePmBuildingUnits), both
 * gated by `openLettingsOfUnits`, which refuses while an ACTIVE or PENDING lease exists; nothing else
 * writes `RentalUnit`; and a lease cannot be created or reactivated on a role-less unit. It stands
 * for data that predates those gates, and for a future route that ends a role without them.
 *
 * The fail-closed catch in `guardRentInvoiceUnit`, and the unreadable-date returns below, have no
 * cheap test: nothing seeds an unreadable lease date (`startDate` is non-null in the schema), and
 * `FakePrisma.failOn` throws only from `create`, so a failing `lease.findFirst` cannot be made. They
 * are small and read by eye; they are untested for that reason, not by accident.
 */
async function leaseAlreadyAllowedCovers(
  tx: Prisma.TransactionClient,
  args: { companyId: string; unitId: string; leaseId: string; periodStartDate: Date; periodEndDate: Date },
): Promise<boolean> {
  const lease = await tx.lease.findFirst({
    where: { id: args.leaseId, companyId: args.companyId, unitId: args.unitId, isDeleted: false },
    select: { status: true, isArchived: true, startDate: true, endDate: true },
  });
  if (!lease || lease.isArchived === true) return false;
  if (lease.status !== "ACTIVE" && lease.status !== "PENDING") return false;
  // A lease whose own days cannot be read lifts nothing: the exception has to be proven, not assumed.
  const startMs = lease.startDate ? new Date(lease.startDate).getTime() : Number.NaN;
  if (Number.isNaN(startMs)) return false;
  const endMs = lease.endDate ? new Date(lease.endDate).getTime() : null;
  if (endMs !== null && Number.isNaN(endMs)) return false;
  if (utcDayOf(args.periodStartDate).getTime() < utcDayOf(new Date(startMs)).getTime()) return false;
  if (endMs !== null && utcDayOf(args.periodEndDate).getTime() > utcDayOf(new Date(endMs)).getTime()) return false;
  /**
   * RULING K (the owner, 15 November 2026): "rent is genuinely owed, so allow it; the Service Fee
   * is not owed before the role, so refuse it."
   *
   * THE CASE IT OPENS. A lease that began BEFORE its unit's Property Management role did — the
   * normal shape when a building is ticked into Property Management in the middle of a letting,
   * since roles are dated from the tick and cannot be back-dated before the building's period
   * began. The hand screen refused those arrears while the automatic bulk run raised the very same
   * ones with no role check at all: ruling J's complaint, pointing the other way.
   *
   * WHAT THE QUESTION BECAME, and why it is not simply dropped. Asking "was the unit in the role
   * on the LEASE'S first day" refused the mirror case. Asking nothing at all would have gone far
   * past the ruling, and the tests said so within a minute: it would have allowed rent on a unit
   * that NEVER held a role (ruling G's whole point), and on a lease that began AFTER the role had
   * ended (ruling J refuses that by name). Neither is rent the company may record.
   *
   * So ruling J's question STAYS and ruling K's is added beside it. Either lifts the refusal:
   *   - J: the unit was in the role on the lease's first day     -> allowed, days after it ended too
   *   - K: it was not, but the unit is in the role TODAY         -> allowed, the mirror case
   * and the cases both refuse are the ones neither ruling opens:
   *   - the unit never held a role                               -> refused (ruling G)
   *   - the lease began after the role had ended                 -> refused (ruling J, by name)
   *   - the days fall in a GAP between two periods               -> refused (nobody ruled on it)
   *
   * The first version of this change asked only K's question, and ruling J's own tests failed
   * within a minute: a lease that began inside the role and outlived it would have been refused.
   *
   * This is only safe because of the other half of the same ruling: the Service Fee is NOT taken
   * for days before the role (`postOwnerRentCollection`). Rent follows the lease, which is the
   * tenant's obligation; the fee follows the role, which is the company's earning.
   */
  // RULING J, unchanged: the lease began while the unit WAS in the role. Days after the role ended
  // are then the paperwork of a letting the system itself allowed, and they stay allowed.
  const leaseFirst = utcDayOf(new Date(startMs));
  const outsideWhenItBegan = await unitIdsOutsidePm(tx, args.companyId, null, leaseFirst, [args.unitId]);
  if (outsideWhenItBegan.length === 0) return true;
  // RULING K, the mirror of it: the arrears are for days BEFORE the unit's role ever began, and the
  // unit is in Property Management TODAY. The company manages this unit now and is billing the
  // arrears of the letting it manages.
  //
  // Both halves are needed. Without "before the role began" this also opened the GAP between two
  // periods — a building ticked, untickled, and ticked again, with a lease begun in the gap and an
  // invoice for the gap's days, which the owner ruled on nowhere and ruling G refuses in spirit.
  // Its ledger review caught that; the day the role began is what shuts it.
  const roleBeganOn = await unitRoleBeganOn(tx, args.companyId, args.unitId);
  if (roleBeganOn === null) return false;
  if (utcDayOf(args.periodStartDate).getTime() >= utcDayOf(roleBeganOn).getTime()) return false;
  const outsideToday = await unitIdsOutsidePm(tx, args.companyId, null, undefined, [args.unitId]);
  return outsideToday.length === 0;
}

/**
 * Inside the transaction that writes the Invoice (Brief 19's rule): claim the Unit's letting guard,
 * then read the rule with `tx`. Only a Unit in a Building with a period writes anything. With `leaseId`
 * (the Invoice's own lease), a refusal for days after the role ended is lifted when that lease was
 * already allowed and covers the Invoice's days (ruling J, above).
 */
export async function guardRentInvoiceUnit(
  tx: Prisma.TransactionClient,
  args: { companyId: string; unitId: string; periodStartDate: Date; periodEndDate: Date; leaseId?: string | null },
): Promise<void> {
  await claimOwnerChargeUnit(tx, args.companyId, args.unitId);
  try {
    await assertRentInvoiceUnitInPm(tx, args.companyId, args.unitId, { start: args.periodStartDate, end: args.periodEndDate });
  } catch (e) {
    if (e instanceof UnitNotInPropertyManagementError && args.leaseId) {
      // Reading the exception must never replace the refusal with something else: if the lease cannot be
      // read, or its row is not what the schema promises, the unit stays refused and the fault is logged.
      let alreadyAllowed = false;
      try {
        alreadyAllowed = await leaseAlreadyAllowedCovers(tx, { ...args, leaseId: args.leaseId });
      } catch (lookupError) {
        logger.error("[PM_ROLE] the running-lease exception could not be read; the refusal stands", lookupError);
      }
      if (alreadyAllowed) return;
    }
    throw e;
  }
}
