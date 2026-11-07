import type { Prisma } from "@prisma/client";
import { attachUnitRole, detachUnitRole } from "@/areas/core/unit-role.service";

/**
 * pm's role table, minimal (brief 8 F; contracts §1 fact 2). `RentalUnit` (`pm_rental_units`) says
 * "this Unit holds the pm role from effectiveFrom to effectiveTo", and nothing else.
 *
 * What it does NOT do yet:
 *   - it holds no rental field. Rents, the service charge override and the Occupancy cache stay on
 *     Unit until step 9 moves them here (ADR-005);
 *   - no existing Unit has a row. Nothing backfills it, and no PM code reads or writes it, so PM's
 *     behaviour and the golden master are unchanged. The backfill is a round 6 candidate (F report);
 *   - no PM screen or route attaches it.
 * Step 9 must: backfill one open row per live Unit PM manages, carry the rental fields onto it, and
 * make PM's readers go through it.
 *
 * Writes go through the core role rules and Unit Event writer (unit-role.service.ts).
 */

type Db = Prisma.TransactionClient;

const periodsOf = (db: Db, companyId: string, unitId: string) =>
  db.rentalUnit.findMany({ where: { companyId, unitId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

export async function attachRentalUnit(db: Db, args: { companyId: string; unitId: string; effectiveFrom: Date; byUserId?: string | null; authorisedByPersonId?: string | null; context?: Record<string, unknown> }) {
  return attachUnitRole(db, { ...args, kind: "PM_RENTAL_UNIT" }, {
    periods: () => periodsOf(db, args.companyId, args.unitId),
    create: (effectiveFrom) =>
      db.rentalUnit.create({ data: { companyId: args.companyId, unitId: args.unitId, effectiveFrom, effectiveTo: null /* section I: written, so `effectiveTo: null` filters match it */, ...(args.byUserId ? { attachedByUserId: args.byUserId } : {}) } }),
  });
}

export async function detachRentalUnit(db: Db, args: { companyId: string; unitId: string; effectiveTo: Date; byUserId?: string | null; authorisedByPersonId?: string | null; context?: Record<string, unknown> }) {
  return detachUnitRole(db, { ...args, kind: "PM_RENTAL_UNIT" }, {
    periods: () => periodsOf(db, args.companyId, args.unitId),
    close: (id, effectiveTo) => db.rentalUnit.update({ where: { id }, data: { effectiveTo, ...(args.byUserId ? { detachedByUserId: args.byUserId } : {}) } }),
  });
}

export const listRentalUnitPeriods = periodsOf;
