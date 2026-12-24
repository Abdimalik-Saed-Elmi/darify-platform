/*
 * THE HARNESS LANE `m2-global-platform` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { authorize } from "@/middlewares/auth";
import globalEntitlementRoutes from "@/routes/global/entitlementRoutes";
import { getAllUsers, getUserById } from "@/controller/global/user/UserController";
import paymentsRoutes from "@/routes/global/paymentsRoutes";
import { getTenantDashboard } from "@/controller/tenant/TenantPortalController";
import { getPropertyOwnerDashboard } from "@/controller/property-owner/PropertyOwnerController";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

/**
 * #153: the two reads of global/selling are served by NestJS (src/platform/billing/overrides, through
 * src/routes/nest/ported-routes.ts); their Express router (src/routes/global/overridesRoutes.ts) is deleted.
 */
export const ported = [
  "GET /api/v1/global/selling/:companyId/overrides",
  "GET /api/v1/global/selling/:companyId/billing",
  // #204: the six reads of global/plans and global/promo-codes (src/platform/billing/catalogue); their Express routers
  // (plansRoutes.ts, promoCodesRoutes.ts) are deleted.
  "GET /api/v1/global/plans",
  "GET /api/v1/global/plans/for-sale",
  "GET /api/v1/global/plans/features",
  "GET /api/v1/global/plans/:id",
  "GET /api/v1/global/promo-codes",
  "GET /api/v1/global/promo-codes/:id/usages",
  // ADR-060: the alarm lists (src/business/books/alarms) and module access (src/platform/entitlements); their Express routers are deleted.
  "GET /api/v1/global/alarms",
  "GET /api/v1/admin/alarms",
  "GET /api/v1/admin/module-access",
  // ADR-060: the dashboards and the platform's reports (src/routes/nest/binders/reports.ts).
  "GET /api/v1/global/dashboard/overview",
  "GET /api/v1/global/dashboard/platform",
  "GET /api/v1/global/reports/platform-summary",
  "GET /api/v1/global/reports/companies-financials",
  "GET /api/v1/admin/dashboard",
  "GET /api/v1/manager/dashboard",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-global-platform` (ticket 49): the 25 read routes of global/plans, global/payments,
   * global/dashboard, global/promo-codes, global/reports, global/selling, global/user, global/alarms,
   * global/entitlements, admin/alarms, admin/dashboard, admin/module-access and the manager, tenant
   * and property-owner dashboards.
   *
   * The APPLICATION'S OWN ROUTERS are imported whole where they do not call the real `authenticate`
   * themselves (plansRoutes, overridesRoutes, paymentsRoutes,
   * promoCodesRoutes, entitlementRoutes); their write
   * registrations are mounted too and the comparator issues and enumerates GETs only. The two
   * dashboard routers that DO call `authenticate` on their own router (global dashboardRoutes.ts,
   * admin DashboardRoutes.ts) are BUILT HERE as m2-settings built settingsRoutes: the application's
   * own handlers, at their own paths, behind their own checkRole. The persona portals are built as
   * m2-owner-tenant-financials built them: the one /dashboard handler behind the portal's own
   * middleware in its own order. Not mounted: /global/company/*, /global/companies (billingRoutes),
   * /global/settings*, /global/audit-logs, /global/notifications - not this lane's routes.
   */
  // src/index.ts:53 - the application registers the books' module ports at startup, before any
  // route; GET /global/dashboard/platform reads the job-failures port and 500s without it. Registered
  // here, inside this lane only, so no other lane's harness changes. Idempotent (books-module-ports.ts).
  registerBooksModulePorts();

  // routes/global/index.ts: authenticate (harness), authorize(GLOBAL_ADMIN), then this lane's
  // registrations in that file's own order.
  const global = Router();
  global.use(authorize(UserRole.GLOBAL_ADMIN));
  global.get("/user/get", getAllUsers);
  global.get("/user/get-by-id/:id", getUserById);
  // ADR-060: /dashboard and /reports are served by NestJS; see `ported`.
  // ADR-060: /alarms is NestJS's now (`ported` above).
  // #153: /selling is NestJS's now (`ported` above); #204: and /plans and /promo-codes.
  global.use("/payments", paymentsRoutes);
  global.use("/entitlements", globalEntitlementRoutes);
  app.use("/api/v1/global", global);

  // routes/admin/index.ts:98-104 - authenticate (harness), requireWritableCompany, authorize(ADMIN);
  // then :107 /dashboard, :240 /alarms, :252 /module-access.
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  // ADR-060: /dashboard is served by NestJS; see `ported`.
  // ADR-060: /alarms and /module-access are NestJS's now (`ported` above).
  app.use("/api/v1/admin", admin);

  // ADR-060: GET /manager/dashboard is served by NestJS; see `ported`.

  // tenant: TenantPortal.Routes.ts:27-29 then :31.
  const tenant = Router();
  tenant.use(requireWritableCompany);
  tenant.use(checkRole([UserRole.TENANT]));
  tenant.get("/dashboard", getTenantDashboard);
  app.use("/api/v1/tenant", tenant);

  // property-owner: PropertyOwner.Routes.ts:24-26 then :28.
  const propertyOwner = Router();
  propertyOwner.use(requireWritableCompany);
  propertyOwner.use(checkRole([UserRole.PROPERTY_OWNER]));
  propertyOwner.get("/dashboard", getPropertyOwnerDashboard);
  app.use("/api/v1/property-owner", propertyOwner);
  return;
}
