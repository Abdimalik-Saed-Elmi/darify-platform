/*
 * THE HARNESS LANE `m2-pos` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import type { Express } from "express";

/*
 * #189: the shop category reads of this lane's router (Product.Routes.ts, under Pos.Routes.ts) are served by NestJS (src/business/stock/reference-lists, src/business/shop/product-category, through
 * src/routes/nest/ported-routes.ts); serve-aggregate.ts serves them behind this harness's header authentication and the
 * mounts' own guards, and adds these claims to the route table (ported-claims.ts). So the lane's table, and its
 * comparator's request plan, are what they were.
 */
export const ported = [
  "GET /api/v1/admin/pos/products/categories",
  "GET /api/v1/manager/pos/products/categories",
  // ADR-060: the Shop Products (Product.Routes.ts is deleted).
  "GET /api/v1/admin/pos/products",
  "GET /api/v1/admin/pos/products/:productId/batches",
  "GET /api/v1/admin/pos/products/:productId/history",
  "GET /api/v1/admin/pos/products/:productId",
  "GET /api/v1/manager/pos/products",
  "GET /api/v1/manager/pos/products/:productId/batches",
  "GET /api/v1/manager/pos/products/:productId/history",
  "GET /api/v1/manager/pos/products/:productId",
  // ADR-060: the till, its sales and the Shop Accounts (Pos.Routes.ts is deleted; src/routes/nest/binders/till.ts).
  "GET /api/v1/admin/pos/catalog",
  "GET /api/v1/admin/pos/tenant-units/:tenantId",
  "GET /api/v1/admin/pos/sales",
  "GET /api/v1/admin/pos/sales/:saleId",
  "GET /api/v1/admin/pos/ledger",
  "GET /api/v1/admin/pos/ledger/:tenantId",
  "GET /api/v1/manager/pos/catalog",
  "GET /api/v1/manager/pos/tenant-units/:tenantId",
  "GET /api/v1/manager/pos/sales",
  "GET /api/v1/manager/pos/sales/:saleId",
  "GET /api/v1/manager/pos/ledger",
  "GET /api/v1/manager/pos/ledger/:tenantId",
] as const;

export function mount(_app: Express): void {
  /*
   * M2 lane `m2-pos`: the 22 read routes of admin/pos and manager/pos. Every one of them is served by NestJS, so this lane
   * mounts nothing; see `ported`.
   */
}
