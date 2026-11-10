import type { OccupancyType, Prisma } from "@prisma/client";
import { ensureOwnerPerson } from "@/areas/core/person.service";
import { syncOwnershipHistory } from "@/areas/core/unit-history.service";
import { notifyOwnershipObservers } from "@/areas/core/ownership-observers";

/**
 * Core Ownership service: the ONLY code that writes Ownership (Phase 0 step 6; ADR-004, ADR-042).
 * `src/areas/core/ownership-single-writer.test.ts` fails the build if anything else writes it.
 *
 * Behaviour is today's, unchanged (Phase 0 changes structure, not behaviour):
 *   - one active Ownership per Unit: opening an active one closes the others at its start date;
 *   - every Ownership carries `ownerShare` = 100% (OWNER_SHARE_WHOLE). Joint ownership is allowed by
 *     the model, but nothing switches it on until PM's joint-owner rules are built (ADR-004);
 *   - `personId` is the Owner's core Person, beside `ownerId` (the owner's login), not in its place.
 *
 * Owner's Share is stored as an integer number of basis points (1/100 of a percent), so 10000 is
 * 100% and the shares of a Unit's concurrent Owners can be checked to sum to exactly 10000 with
 * integer arithmetic. Prisma's MongoDB connector has no Decimal and a Float cannot sum exactly
 * (the reason ADR-010 stores money as integer minor units).
 *
 * Core: imports nothing from a module. Callers that keep module caches (pm's occupancy) refresh
 * them themselves after calling in.
 */

type Db = Prisma.TransactionClient;

/** 100% in basis points. */
export const OWNER_SHARE_WHOLE = 10_000;

export type OpenOwnershipInput = {
  unitId: string;
  companyId: string;
  ownerId: string;
  startDate: Date;
  endDate?: Date | null;
  isActive?: boolean;
};

/** Opens an Ownership. When it is active, every other active Ownership of the Unit ends at its start date. */
export async function openOwnership(db: Db, input: OpenOwnershipInput): Promise<{ id: string }> {
  const isActive = input.isActive !== false;
  if (isActive) {
    await db.ownership.updateMany({
      where: { unitId: input.unitId, companyId: input.companyId, isDeleted: false, isActive: true },
      data: { isActive: false, endDate: input.startDate },
    });
  }
  const personId = await ensureOwnerPerson(db, input.ownerId);
  const created = await db.ownership.create({
    data: {
      unitId: input.unitId,
      companyId: input.companyId,
      ownerId: input.ownerId,
      startDate: input.startDate,
      endDate: input.endDate ?? undefined,
      isActive,
      ownerShare: OWNER_SHARE_WHOLE,
      ...(personId ? { personId } : {}),
    },
    select: { id: true },
  });
  // Phase 0 step 7: Unit History (ADR-012). Writes OWNERSHIP_ENDED for the one closed above and
  // OWNERSHIP_BEGAN for this one. No staff member has a Person, so authorisedByPersonId stays null.
  await syncOwnershipHistory(db, input.unitId);
  // Phase 0 step 8 (ADR-025): pm's Management Mandate follows the Ownership (ownership-observers.ts).
  await notifyOwnershipObservers(db, { unitId: input.unitId, companyId: input.companyId, ownershipId: created.id, kind: "opened" });
  return created;
}

export type OwnershipChange = {
  startDate?: Date;
  endDate?: Date | null;
  isActive?: boolean;
  /** Soft delete, as today. An Ownership row is never removed. */
  isDeleted?: boolean;
};

/** Changes an Ownership's dates, active flag or soft-delete flag. Keys left undefined are untouched. */
export async function changeOwnership(db: Db, ownershipId: string, change: OwnershipChange): Promise<void> {
  const data: Prisma.OwnershipUpdateInput = {};
  if (change.startDate !== undefined) data.startDate = change.startDate;
  if (change.endDate !== undefined) data.endDate = change.endDate;
  if (change.isActive !== undefined) data.isActive = change.isActive;
  if (change.isDeleted !== undefined) data.isDeleted = change.isDeleted;
  const row = await db.ownership.update({ where: { id: ownershipId }, data, select: { unitId: true, companyId: true } });
  // Phase 0 step 7: Unit History (ADR-012): an end, or a CORRECTION for any other change.
  await syncOwnershipHistory(db, row.unitId);
  // Phase 0 step 8 (ADR-025): the Mandate mirrors the change.
  await notifyOwnershipObservers(db, { unitId: row.unitId, companyId: row.companyId, ownershipId, kind: "changed" });
}

/**
 * Writes the Occupancy cache on a Unit's active Ownerships. The cache is pm's (ADR-005) and leaves
 * Ownership in step 9; until then pm's single cache writer (`syncUnitOccupancy`) writes it here.
 */
export async function writeOwnershipOccupancyCache(db: Db, unitId: string, occupancyType: OccupancyType): Promise<void> {
  await db.ownership.updateMany({
    where: { unitId, isActive: true, isDeleted: false, occupancyType: { not: occupancyType } },
    data: { occupancyType },
  });
}
