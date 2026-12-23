import type { Prisma } from "@prisma/client";
import { HandoverRefused, type HandoverSource } from "@/business/core/unit-handover";
import { activeInventoryItem, detachInventoryItem } from "@/business/sales/inventory-item.service";
import { recordIdPattern } from "@/utils/record-id";

/**
 * sales' side of the unit handover (brief 8 section I): the closed sale, and the detach of the
 * sales role. sales reads only its own tables and core; never pm or assoc.
 *
 * Inherits, does not re-implement: the detach is section F's `detachInventoryItem` (the role rules
 * and the ROLE_DETACHED Unit Event are F's, through core), and the sale is section G's `Deal` in
 * its CLOSED state (G's SalesDealState). Nothing here writes a table.
 */
type Db = Prisma.TransactionClient;

const OBJECT_ID = recordIdPattern(/^[0-9a-f]{24}$/i);

export const salesHandoverSource: HandoverSource = {
  module: "sales",

  async closedSale(db: Db, { companyId, unitId, saleRef }) {
    const deal = OBJECT_ID.test(saleRef)
      ? await db.deal.findFirst({ where: { id: saleRef, companyId }, select: { unitId: true, buyerPersonId: true, sellerPersonId: true, state: true } })
      : null;
    if (!deal) throw new HandoverRefused("SALE_NOT_FOUND", "No sale with that reference in this company.", { saleRef });
    if (deal.unitId !== unitId) throw new HandoverRefused("SALE_FOR_ANOTHER_UNIT", "That sale is for a different Unit.", { saleRef, saleUnitId: deal.unitId });
    if (deal.state !== "CLOSED") {
      throw new HandoverRefused("SALE_NOT_CLOSED", "A Unit is handed over only once its sale has closed.", { saleRef, state: deal.state });
    }
    if (!(await activeInventoryItem(db, companyId, unitId))) {
      throw new HandoverRefused("NOT_IN_SALES", "The Unit holds no open sales role: it has already been handed over, or was never taken into sales.");
    }
    // brief 16 P3-A: the seller too, so core can let the Company itself sell a Unit with no Ownership row.
    return { buyerPersonId: deal.buyerPersonId, sellerPersonId: deal.sellerPersonId ?? null };
  },

  async detach(db: Db, { companyId, unitId, on, context }) {
    const row = await detachInventoryItem(db, { companyId, unitId, effectiveTo: on, context });
    return { module: "sales", roleKind: "SALES_INVENTORY_ITEM", ref: row.id, outcome: "DETACHED" };
  },
};
