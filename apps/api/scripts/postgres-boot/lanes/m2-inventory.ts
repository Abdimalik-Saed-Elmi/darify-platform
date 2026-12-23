/*
 * THE HARNESS LANE `m2-inventory` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";
import { authorize } from "@/middlewares/auth";

/*
 * #189: the inventory (supply) category reads of this lane's router (Inventory.Routes.ts) are served by NestJS (src/business/stock/reference-lists, src/business/shop/product-category, through
 * src/routes/nest/ported-routes.ts); serve-aggregate.ts serves them behind this harness's header authentication and the
 * mounts' own guards, and adds these claims to the route table (ported-claims.ts). So the lane's table, and its
 * comparator's request plan, are what they were.
 */
export const ported = [
  "GET /api/v1/admin/inventory/categories",
  "GET /api/v1/admin/inventory/categories/:categoryId",
  // ADR-060: Inventory.Routes.ts is deleted - every /inventory/items route is served by NestJS (src/business/stock/inventory).
  "GET /api/v1/admin/inventory/items/low-stock",
  "GET /api/v1/admin/inventory/items/export",
  "GET /api/v1/admin/inventory/items",
  "GET /api/v1/admin/inventory/items/:itemId/usages",
  "GET /api/v1/admin/inventory/items/:itemId/history",
  "GET /api/v1/admin/inventory/items/:itemId/batches",
  "GET /api/v1/admin/inventory/items/:itemId",
  "GET /api/v1/manager/inventory/categories",
  "GET /api/v1/manager/inventory/categories/:categoryId",
  "GET /api/v1/manager/inventory/items/low-stock",
  "GET /api/v1/manager/inventory/items/export",
  "GET /api/v1/manager/inventory/items",
  "GET /api/v1/manager/inventory/items/:itemId/usages",
  "GET /api/v1/manager/inventory/items/:itemId/history",
  "GET /api/v1/manager/inventory/items/:itemId/batches",
  "GET /api/v1/manager/inventory/items/:itemId",
] as const;

export function mount(app: Express): void {
  // admin/index.ts:98-104 then :218 - authenticate (harness), requireWritableCompany, authorize(ADMIN).
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  // ADR-060: the router this mounted at /inventory is deleted; every route of it is a `ported` claim above.
  app.use("/api/v1/admin", admin);

  // Manager.Routes.ts:59-62 then its `/inventory` mount - the manager scope is the app's own.
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  app.use("/api/v1/manager", manager);
  return;
}
