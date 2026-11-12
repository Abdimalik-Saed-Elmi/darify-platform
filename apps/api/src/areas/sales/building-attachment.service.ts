import type { Prisma, SalesCapacity, SalesSellMode } from "@prisma/client";
import { attachBuildingRole, detachBuildingRole } from "@/areas/core/building-role.service";

/**
 * sales's building attachment (Brief 16 item 4; BRIEF-16-contracts.md section 2, rulings D1, D4).
 * `SalesBuildingAttachment` (`sales_building_attachments`) says "this Building is in the Company's
 * sales business from effectiveFrom to effectiveTo", with what belongs to the Building there: how it
 * is offered (`sellMode`, `capacity`), what the Company paid (`costMinor`), the asking price and the
 * offer's words. The ONLY writer of the table
 * (src/areas/sales/building-attachment-single-writer.test.ts fails the build otherwise).
 *
 * This file holds the table access for the PERIOD ROW only:
 *   - which Units are for sale is the per-unit role table (`SalesInventoryItem`,
 *     inventory-item.service.ts). Attaching and detaching the Units is the bulk action built on top of
 *     this file, through `attachInventoryItem` / `detachInventoryItem`;
 *   - the price sold is the sum of the closed Deals and is never stored;
 *   - nothing is posted to the books for the cost (ruling D4). Money is integer minor units (ADR-010);
 *   - `sellMode: WHOLE` is a recorded fact: no flow sells a Building as one item.
 *
 * Rows are never deleted: ending sets `effectiveTo` once, and attaching again is a new row. The rules
 * (one open period per Building, no overlap, UTC day keys) are the core building-attachment
 * service's, shared with pm and assoc. No Unit Event is written here. Callers pass a transaction.
 */

type Db = Prisma.TransactionClient;

export type OpenSalesBuildingAttachment = {
  companyId: string;
  buildingId: string;
  effectiveFrom: Date;
  sellMode: SalesSellMode;
  capacity: SalesCapacity;
  /** Integer minor units of `currency` (ADR-010). */
  costMinor?: number | null;
  /** Integer minor units of `currency` (ADR-010). */
  askingPriceMinor?: number | null;
  /** ISO code. The caller supplies the Company's currency when the request names none. */
  currency: string;
  offerTerms?: string | null;
  description?: string | null;
  viewingArrangements?: string | null;
  byUserId?: string | null;
};
export type CloseSalesBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };

/** Every period of the Building in sales, closed ones included, oldest first. */
export const listSalesBuildingAttachmentPeriods = (db: Db, companyId: string, buildingId: string) =>
  db.salesBuildingAttachment.findMany({ where: { companyId, buildingId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

export async function openSalesBuildingAttachment(db: Db, args: OpenSalesBuildingAttachment) {
  return attachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "SALES_BUILDING_ATTACHMENT", effectiveFrom: args.effectiveFrom }, {
    periods: () => listSalesBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    create: (effectiveFrom) =>
      db.salesBuildingAttachment.create({
        data: {
          companyId: args.companyId,
          buildingId: args.buildingId,
          effectiveFrom,
          effectiveTo: null,
          sellMode: args.sellMode,
          capacity: args.capacity,
          costMinor: args.costMinor ?? null,
          askingPriceMinor: args.askingPriceMinor ?? null,
          currency: args.currency,
          offerTerms: args.offerTerms ?? null,
          description: args.description ?? null,
          viewingArrangements: args.viewingArrangements ?? null,
          attachedByUserId: args.byUserId ?? null,
          detachedByUserId: null,
        },
      }),
  });
}

export async function closeSalesBuildingAttachment(db: Db, args: CloseSalesBuildingAttachment) {
  return detachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "SALES_BUILDING_ATTACHMENT", effectiveTo: args.effectiveTo }, {
    periods: () => listSalesBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    close: (id, effectiveTo) => db.salesBuildingAttachment.update({ where: { id }, data: { effectiveTo, ...(args.byUserId ? { detachedByUserId: args.byUserId } : {}) } }),
  });
}
