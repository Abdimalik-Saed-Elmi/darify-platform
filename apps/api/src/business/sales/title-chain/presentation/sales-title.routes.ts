/**
 * The paths NestJS serves for sales' title chain and inventory items, written ONCE (issue #194). The controller
 * registers them and the composition root (src/routes/nest/ported-routes.ts) puts the admin mount's legacy guard chain
 * and the sales Module switch in front of exactly these paths - once for the inventory items (Sales.Routes.ts), twice
 * for the title chain (Express ran Sales.Routes.ts's switch, then Title.Routes.ts's), and the evidence's multer last.
 *
 * These are the no-money ones. The listings are src/business/sales/listings' and the title holds (the double-sale check
 * and its resolution, with the holds' reads) src/business/sales/title-holds' (ADR-060).
 */
export const SALES_TITLE_RULES_ROUTE = "api/v1/admin/sales/title/rules";

export const SALES_TITLE_UNIT_CHAIN_ROUTE = "api/v1/admin/sales/title/units/:unitId/chain";

export const SALES_TITLE_CHAIN_ROUTE = "api/v1/admin/sales/title/chains/:chainId";

export const SALES_TITLE_LINKS_ROUTE = "api/v1/admin/sales/title/chains/:chainId/links";

export const SALES_TITLE_EVIDENCE_ROUTE = "api/v1/admin/sales/title/chains/:chainId/evidence";

export const SALES_TITLE_COMPLETENESS_ROUTE = "api/v1/admin/sales/title/chains/:chainId/completeness";

export const SALES_INVENTORY_ITEMS_ROUTE = "api/v1/admin/sales/units/:unitId/inventory-items";

export const SALES_INVENTORY_ATTACH_ROUTE = "api/v1/admin/sales/units/:unitId/inventory-item";

export const SALES_INVENTORY_DETACH_ROUTE = "api/v1/admin/sales/units/:unitId/inventory-item/detach";
