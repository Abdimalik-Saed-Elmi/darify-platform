/*
 * THE HARNESS LANE `m2-pos` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope, requireManagerTenantVisible } from "@/utils/manager-scope";
import { authorize } from "@/middlewares/auth";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import posRoutes from "@/routes/admin/pos/Pos.Routes";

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
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-pos`, PORTED BY TICKET 66 from origin/m2-pos (6627d3de), unchanged: Pos.Routes.ts
   * under the admin portal (routes/admin/index.ts:222) and the manager portal (Manager.Routes.ts, the
   * same router instance), each in its own chain, with registerBooksModulePorts().
   */
  registerBooksModulePorts();
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/pos", posRoutes); // routes/admin/index.ts:222
  app.use("/api/v1/admin", admin);

  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  // SECURITY #26 (6 Dec 2026): Manager.Routes.ts's route guards on the four POS routes that name one tenant.
  const posTenantInPath = requireManagerTenantVisible((req) => req.params.tenantId);
  manager.get("/pos/tenant-units/:tenantId", posTenantInPath);
  manager.get("/pos/ledger/:tenantId", posTenantInPath);
  manager.post("/pos/ledger/:tenantId/payments", posTenantInPath);
  manager.post("/pos/sales", requireManagerTenantVisible((req) => req.body?.tenantId));
  manager.use("/pos", posRoutes); // Manager.Routes.ts
  app.use("/api/v1/manager", manager);
  return;
}
