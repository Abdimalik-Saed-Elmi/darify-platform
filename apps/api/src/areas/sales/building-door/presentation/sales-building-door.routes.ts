/**
 * The paths NestJS serves for sales' building door, written ONCE (issue #110). The controller registers them and the
 * composition root (src/routes/nest/ported-routes.ts) puts the admin mount's legacy guard chain - and the sales Module
 * switch the router ran (Sales.Routes.ts: requireModule("sales")) - in front of exactly these paths.
 *
 * Only the four no-money routes left Express. POST and PATCH .../attachment write costMinor and askingPriceMinor and
 * stay there until Phase 3 (RUN.md section 4, 8 Dec).
 */
export const SALES_BUILDING_ATTACHMENTS_ROUTE = "api/v1/admin/sales/buildings/:buildingId/attachments";

export const SALES_BUILDING_END_ROUTE = "api/v1/admin/sales/buildings/:buildingId/attachment/end";

export const SALES_BUILDING_TITLE_CHAIN_ROUTE = "api/v1/admin/sales/buildings/:buildingId/title-chain";

export const SALES_BUILDING_TITLE_EVIDENCE_ROUTE = "api/v1/admin/sales/buildings/:buildingId/title-chain/evidence";
