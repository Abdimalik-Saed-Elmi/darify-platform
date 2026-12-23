import type { Prisma } from "@prisma/client";
import { attachUnitRole, detachUnitRole } from "@/business/core/unit-role.service";
import { OPEN_LISTING_STATES } from "@/business/sales/listing-rules";
import { nullOrUnsetArms } from "@/utils/mongo-filters";

/**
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

/**
 * The open inventory item of the Unit (no effectiveTo), if any. On MongoDB `effectiveTo: null` does
 * not match a document that lacks the field, so match both, the codebase convention
 * (books.service.ts UNLINKED). Every create writes `effectiveTo: null` explicitly as well.
 *
 * P2-12 (#110): the two arms come from utils/mongo-filters.ts, so MongoDB's filter is byte-for-byte the
 * inline literal it replaced and PostgreSQL gets the one arm MEASURED for this column. The inline
 * `isSet` made every PostgreSQL caller of this read answer 500 - POST /sales/buildings/:id/attachment/end
 * and sales attach among them (docs/docs/findings/P2-12-business-doors/measure).
 */
export const activeInventoryItem = (db: Db, companyId: string, unitId: string) =>
  db.salesInventoryItem.findFirst({ where: { companyId, unitId, OR: nullOrUnsetArms("effectiveTo", "SalesInventoryItem") }, orderBy: { effectiveFrom: "desc" } });

export async function attachInventoryItem(
  db: Db,
  args: { companyId: string; unitId: string; effectiveFrom: Date; byUserId?: string | null; authorisedByPersonId?: string | null; context?: Record<string, unknown> },
) {
  return attachUnitRole(db, { ...args, kind: "SALES_INVENTORY_ITEM" }, {
    periods: () => listInventoryItemPeriods(db, args.companyId, args.unitId),
    create: (effectiveFrom) =>
      db.salesInventoryItem.create({
        data: { companyId: args.companyId, unitId: args.unitId, effectiveFrom, effectiveTo: null, attachedByUserId: args.byUserId ?? null, detachedByUserId: null },
      }),
  });
}

/** Refused while the item has an open listing (DRAFT, LISTED or UNDER_OFFER): withdraw it, or close the sale, first. */
export async function detachInventoryItem(
  db: Db,
  args: { companyId: string; unitId: string; effectiveTo: Date; byUserId?: string | null; authorisedByPersonId?: string | null; context?: Record<string, unknown> },
) {
  const open = await activeInventoryItem(db, args.companyId, args.unitId);
  if (open) {
    const openListing = await db.listing.count({ where: { companyId: args.companyId, salesInventoryItemId: open.id, state: { in: [...OPEN_LISTING_STATES] } } });
    if (openListing) throw new InventoryItemRuleError("OPEN_LISTING", "This unit has an open listing. Withdraw it, or close the sale, before taking the unit out of sales inventory.");
  }
  return detachUnitRole(db, { ...args, kind: "SALES_INVENTORY_ITEM" }, {
    periods: () => listInventoryItemPeriods(db, args.companyId, args.unitId),
    close: (id, effectiveTo) =>
      db.salesInventoryItem.update({ where: { id }, data: { effectiveTo, ...(args.byUserId ? { detachedByUserId: args.byUserId } : {}) } }),
  });
}
