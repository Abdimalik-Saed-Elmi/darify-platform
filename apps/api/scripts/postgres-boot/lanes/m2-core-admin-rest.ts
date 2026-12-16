/*
 * THE HARNESS LANE `m2-core-admin-rest` (#121): everything of m2-core-admin that is not the module.
 *
 * #121 split the MIXED lane `m2-core-admin` of lane-mounts.ts (c7af2230) in two: `m2-core-admin-module` mounts the
 * buildings/core module's routers and nothing else, `m2-core-admin-rest` mounts the rest. Each half is
 * that block's mounts, VERBATIM, in that block's order, behind that block's portal middleware; the
 * union of the two route tables is the old lane's table (scripts/p2/lane-split/evidence/split-proof.json). The
 * comparator lane of the same name (scripts/ab-comparator/lanes.ts) compares exactly this half.
 */
import { Router, type Express } from "express";
import leaseUnderUnitRoutes from "@/routes/admin/lease/LeaseUnderUnit.Routes";
import { assignmentRouter as unitAssignmentRoutes, feeSettingsRouter as unitFeeSettingsRoutes } from "@/routes/admin/owner/UnitOwnerExtras.Routes";
import ownerRoutes from "@/routes/admin/owner/Owner.Routes";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import reservationUnderUnitRoutes from "@/routes/admin/lease/ReservationUnderUnit.Routes";
import globalBillingRoutes from "@/routes/global/billingRoutes";
import * as coreAdminCompanyController from "@/controller/global/company/CompanyController";
import { getCompanyTimeZoneOptions } from "@/controller/admin/setting/CompanyProfileController";

/*
 * #163: the two maintenance-request reads of /admin/buildings/:buildingId this lane compares are served by NestJS
 * (src/areas/pm/maintenance, through src/routes/nest/ported-routes.ts); their Express router
 * (BuildingMaintenance.Routes.ts) is deleted. serve-aggregate.ts adds these claims to the route table (ported-claims.ts).
 */
export const ported = [
  "GET /api/v1/admin/buildings/:buildingId/maintenance-requests",
  "GET /api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId",
  // #189: the Units of Measure read (UnitsOfMeasure.Routes.ts is deleted).
  "GET /api/v1/admin/units-of-measure",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-core-admin`, PORTED BY TICKET 66 from origin/m2-core-admin-retake-0735 (6002c6a3): each
   * router mounted DIRECTLY on the app, with no portal-level middleware (only `authenticate` is
   * replaced, by the header middleware every lane uses). Paths: routes/admin/index.ts:148-219 and
   * routes/global/index.ts:56-67.
   *
   * #163: buildingMaintenanceRoutes (pm's maintenance router) is deleted; its reads are NestJS's (`ported`).
   */
  app.use("/api/v1/admin/units/:unitId/leases", requirePmForWrites("/units/:unitId/leases"), leaseUnderUnitRoutes);
  app.use("/api/v1/admin/units/:unitId/reservations", requirePmForWrites("/units/:unitId/reservations"), reservationUnderUnitRoutes);
  app.use("/api/v1/admin/units/:unitId/assignment", requirePmForWrites("/units/:unitId/assignment"), unitAssignmentRoutes);
  app.use("/api/v1/admin/units/:unitId/fee-settings", requirePmForWrites("/units/:unitId/fee-settings"), unitFeeSettingsRoutes);

  app.use("/api/v1/admin/owners", ownerRoutes);
  // #189: /units-of-measure is served by NestJS; see `ported`.

  // #163: /buildings/:buildingId/maintenance-requests is served by NestJS; see `ported`.

  app.use("/api/v1/global/companies", globalBillingRoutes);

  const globalCompany = Router();
  globalCompany.get("/company/timezones", getCompanyTimeZoneOptions); // global/index.ts:56
  globalCompany.get("/company/get", coreAdminCompanyController.getAllCompanies); // :57
  globalCompany.get("/company/get-by-id/:id", coreAdminCompanyController.getCompanyById); // :58
  globalCompany.get("/company/report/:id", coreAdminCompanyController.getCompanyReport); // :64
  globalCompany.get("/company/analytics/:id", coreAdminCompanyController.getCompanyAnalytics); // :65
  globalCompany.get("/company/analytics", coreAdminCompanyController.getAllCompaniesAnalytics); // :66
  globalCompany.get("/company/branches/:id", coreAdminCompanyController.getCompanyBranches); // :67
  app.use("/api/v1/global", globalCompany);
}
