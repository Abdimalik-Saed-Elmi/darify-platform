import type { Prisma } from "@prisma/client";
import { recordUnitRoleCorrection } from "@/business/core/unit-history.service";
import { attachUnitRole, detachUnitRole, UnitRoleRuleError } from "@/business/core/unit-role.service";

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
      db.rentalUnit.create({ data: { companyId: args.companyId, unitId: args.unitId, effectiveFrom, effectiveTo: null, attachedByUserId: args.byUserId ?? null, detachedByUserId: null } }),
  });
}

export async function detachRentalUnit(db: Db, args: { companyId: string; unitId: string; effectiveTo: Date; byUserId?: string | null; authorisedByPersonId?: string | null; context?: Record<string, unknown> }) {
  return detachUnitRole(db, { ...args, kind: "PM_RENTAL_UNIT" }, {
    periods: () => periodsOf(db, args.companyId, args.unitId),
    close: (id, effectiveTo) => db.rentalUnit.update({ where: { id }, data: { effectiveTo, ...(args.byUserId ? { detachedByUserId: args.byUserId } : {}) } }),
  });
}

/**
 * Brief 19 (the owner's ruling of 13 November 2026, "CHANGE START DATE"): put right the START of a
 * role row that was typed wrongly. The ONLY write that moves a `RentalUnit`'s `effectiveFrom`; the
 * row is kept (nothing is deleted or re-created) and a CORRECTION Unit Event is appended in the same
 * transaction, holding who, the old date, the new date and the reason
 * (core `recordUnitRoleCorrection`). The original ROLE_ATTACHED event is not touched.
 *
 * The caller (building-attachment.service.ts `changePmBuildingStart`) decides WHICH rows move and
 * refuses, by name, what may not. The two rules a role row can never break are held again here, so
 * no other caller can break them: the row still ends after it begins, and it overlaps no other row
 * of the Unit (a row that holds no day, begun and ended on one date, overlaps nothing).
 */
export async function correctRentalUnitStart(
  db: Db,
  args: { companyId: string; unitId: string; roleId: string; effectiveFrom: Date; reason: string; byUserId?: string | null; byUserName?: string | null; context?: Record<string, unknown>; now?: Date },
) {
  const rows = await periodsOf(db, args.companyId, args.unitId);
  const row = rows.find((r) => r.id === args.roleId);
  if (!row) throw new UnitRoleRuleError("NOT_ATTACHED", "This unit holds no rental unit role.");
  const from = args.effectiveFrom;
  const end = (d: Date | null | undefined) => (d == null ? Number.POSITIVE_INFINITY : d.getTime());
  if (from.getTime() >= end(row.effectiveTo)) throw new UnitRoleRuleError("DETACH_BEFORE_ATTACH", "The rental unit role cannot end before it began.");
  const holdsDays = (r: { effectiveFrom: Date; effectiveTo?: Date | null }) => end(r.effectiveTo) > r.effectiveFrom.getTime();
  const clash = rows.find((r) => r.id !== row.id && holdsDays(r) && from.getTime() < end(r.effectiveTo) && r.effectiveFrom.getTime() < end(row.effectiveTo));
  if (clash) throw new UnitRoleRuleError("ATTACH_INSIDE_PAST_PERIOD", "The rental unit role of this unit was attached until a later date. Choose a date on or after it ended.");
  const previousEffectiveFrom = row.effectiveFrom;
  const updated = await db.rentalUnit.update({ where: { id: row.id }, data: { effectiveFrom: from } });
  await recordUnitRoleCorrection(db, {
    companyId: args.companyId,
    unitId: args.unitId,
    kind: "PM_RENTAL_UNIT",
    roleId: row.id,
    previousEffectiveFrom,
    effectiveFrom: from,
    effectiveTo: row.effectiveTo ?? null,
    reason: args.reason,
    byUserId: args.byUserId,
    byUserName: args.byUserName,
    context: args.context,
    now: args.now,
  });
  return updated;
}

export const listRentalUnitPeriods = periodsOf;
