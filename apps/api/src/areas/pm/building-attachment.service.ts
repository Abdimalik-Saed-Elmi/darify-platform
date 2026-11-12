import type { Prisma } from "@prisma/client";
import { attachBuildingRole, detachBuildingRole } from "@/areas/core/building-role.service";

/**
 * pm's building attachment (Brief 16 item 4; BRIEF-16-contracts.md section 2, ruling D1).
 * `PmBuildingAttachment` (`pm_building_attachments`) says "this Building is in Property Management
 * from effectiveFrom to effectiveTo", and nothing else. The ONLY writer of the table
 * (src/areas/pm/building-attachment-single-writer.test.ts fails the build otherwise).
 *
 * This file holds the table access for the PERIOD ROW only:
 *   - which Units are let is the per-unit role table (`RentalUnit`, rental-unit.service.ts). Attaching
 *     and detaching the Units is the bulk action built on top of this file, through
 *     `attachRentalUnit` / `detachRentalUnit`;
 *   - no existing Building has a row: nothing backfills it (ruling D2), and no mandate, lease, fee
 *     setting or staff assignment reads or is written by it. Property Management does not move.
 *
 * Rows are never deleted: ending sets `effectiveTo` once, and attaching again is a new row. The rules
 * (one open period per Building, no overlap, UTC day keys) are the core building-attachment
 * service's, shared with sales and assoc. No Unit Event is written here. Callers pass a transaction.
 */

type Db = Prisma.TransactionClient;

export type OpenPmBuildingAttachment = { companyId: string; buildingId: string; effectiveFrom: Date; byUserId?: string | null };
export type ClosePmBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };

/** Every period of the Building in Property Management, closed ones included, oldest first. */
export const listPmBuildingAttachmentPeriods = (db: Db, companyId: string, buildingId: string) =>
  db.pmBuildingAttachment.findMany({ where: { companyId, buildingId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

export async function openPmBuildingAttachment(db: Db, args: OpenPmBuildingAttachment) {
  return attachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "PM_BUILDING_ATTACHMENT", effectiveFrom: args.effectiveFrom }, {
    periods: () => listPmBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    create: (effectiveFrom) =>
      db.pmBuildingAttachment.create({
        data: { companyId: args.companyId, buildingId: args.buildingId, effectiveFrom, effectiveTo: null, attachedByUserId: args.byUserId ?? null, detachedByUserId: null },
      }),
  });
}

export async function closePmBuildingAttachment(db: Db, args: ClosePmBuildingAttachment) {
  return detachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "PM_BUILDING_ATTACHMENT", effectiveTo: args.effectiveTo }, {
    periods: () => listPmBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    close: (id, effectiveTo) => db.pmBuildingAttachment.update({ where: { id }, data: { effectiveTo, ...(args.byUserId ? { detachedByUserId: args.byUserId } : {}) } }),
  });
}
