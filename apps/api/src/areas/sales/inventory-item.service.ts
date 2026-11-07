import type { Prisma } from "@prisma/client";
import { attachUnitRole, detachUnitRole } from "@/areas/core/unit-role.service";

/**
 * STUB of section F (b8-f at 07:00), for section I: F's interface, without the open-Listing check.
 *
 * sales's role table (brief 8 F): `SalesInventoryItem` (`sales_inventory_items`) says "this Unit is in
 * the Company's sales inventory from effectiveFrom to effectiveTo". It attaches to the core Unit by
 * `unitId`, and the Unit's identity never changes. Rows are never deleted: detaching sets
 * `effectiveTo`, and selling the Unit again later is a new row. The rules and the Unit Event are the
 * core role service's (unit-role.service.ts), shared with pm's RentalUnit and assoc's AssocUnit.
 *
 * Holding this role alongside pm's RentalUnit is correct: a tenanted Unit may be for sale, and the
 * buyer buys subject to the tenancy. sales never reads pm to know that (see listing.service.ts).
 *
 * Section I (handover) calls detachInventoryItem when a sale closes; section G reads the open item
 * through activeInventoryItem.
 */

type Db = Prisma.TransactionClient;

export class InventoryItemRuleError extends Error {
  constructor(
    readonly code: "OPEN_LISTING",
    message: string,
  ) {
    super(message);
    this.name = "InventoryItemRuleError";
  }
}

export const listInventoryItemPeriods = (db: Db, companyId: string, unitId: string) =>
  db.salesInventoryItem.findMany({ where: { companyId, unitId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

/** The open inventory item of the Unit (no effectiveTo), if any. */
export const activeInventoryItem = (db: Db, companyId: string, unitId: string) =>
  db.salesInventoryItem.findFirst({ where: { companyId, unitId, effectiveTo: null }, orderBy: { effectiveFrom: "desc" } });

export async function attachInventoryItem(
  db: Db,
  args: { companyId: string; unitId: string; effectiveFrom: Date; byUserId?: string | null; authorisedByPersonId?: string | null; context?: Record<string, unknown> },
) {
  return attachUnitRole(db, { ...args, kind: "SALES_INVENTORY_ITEM" }, {
    periods: () => listInventoryItemPeriods(db, args.companyId, args.unitId),
    create: (effectiveFrom) =>
      db.salesInventoryItem.create({
        data: { companyId: args.companyId, unitId: args.unitId, effectiveFrom, effectiveTo: null /* section I: written, so `effectiveTo: null` filters match it */, ...(args.byUserId ? { attachedByUserId: args.byUserId } : {}) },
      }),
  });
}

/** Refused while the item has an open listing (DRAFT, LISTED or UNDER_OFFER): withdraw it, or close the sale, first. */
export async function detachInventoryItem(
  db: Db,
  args: { companyId: string; unitId: string; effectiveTo: Date; byUserId?: string | null; authorisedByPersonId?: string | null; context?: Record<string, unknown> },
) {
  // STUB (section I): F's version also refuses here while the item has an open Listing (DRAFT,
  // LISTED, UNDER_OFFER). This branch has no Listing model; G moves the Listing to SOLD on closing.
  return detachUnitRole(db, { ...args, kind: "SALES_INVENTORY_ITEM" }, {
    periods: () => listInventoryItemPeriods(db, args.companyId, args.unitId),
    close: (id, effectiveTo) =>
      db.salesInventoryItem.update({ where: { id }, data: { effectiveTo, ...(args.byUserId ? { detachedByUserId: args.byUserId } : {}) } }),
  });
}
