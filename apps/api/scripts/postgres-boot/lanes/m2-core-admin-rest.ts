/*
 * THE HARNESS LANE `m2-core-admin-rest` (#121): everything of m2-core-admin that is not the module.
 *
 * #121 split the MIXED lane `m2-core-admin` of lane-mounts.ts (c7af2230) in two: `m2-core-admin-module` mounts the
 * buildings/core module's routers and nothing else, `m2-core-admin-rest` mounts the rest. Each half is
 * that block's mounts, VERBATIM, in that block's order, behind that block's portal middleware; the
 * union of the two route tables is the old lane's table (scripts/p2/lane-split/proof.json). The
 * comparator lane of the same name (scripts/ab-comparator/lanes.ts) compares exactly this half.
 */
import { Router, type Express } from "express";
import { buildingMaintenanceRoutes } from "@/routes/admin/building/Building.Routes";
import leaseUnderUnitRoutes from "@/routes/admin/lease/LeaseUnderUnit.Routes";
import { assignmentRouter as unitAssignmentRoutes, feeSettingsRouter as unitFeeSettingsRoutes } from "@/routes/admin/owner/UnitOwnerExtras.Routes";
import ownerRoutes from "@/routes/admin/owner/Owner.Routes";
import unitsOfMeasureRoutes from "@/routes/admin/inventory/UnitsOfMeasure.Routes";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import reservationUnderUnitRoutes from "@/routes/admin/lease/ReservationUnderUnit.Routes";
import globalBillingRoutes from "@/routes/global/billingRoutes";
import * as coreAdminCompanyController from "@/controller/global/company/CompanyController";
import { getCompanyTimeZoneOptions } from "@/controller/admin/setting/CompanyProfileController";

export function mount(app: Express): void {
  /*
   * M2 lane `m2-core-admin`, PORTED BY TICKET 66 from origin/m2-core-admin-retake-0735 (6002c6a3): each
   * router mounted DIRECTLY on the app, with no portal-level middleware (only `authenticate` is
   * replaced, by the header middleware every lane uses). Paths: routes/admin/index.ts:148-219 and
   * routes/global/index.ts:56-67.
   *
   * buildingMaintenanceRoutes is pm's maintenance router; it is EXPORTED by Building.Routes.ts, the
   * module's router file, but it is not the module's (reach.mjs MODULE_ROUTER_EXPORTS). Until the
   * deletion PR moves it out of that file, this half loads that file for it.
   */
  app.use("/api/v1/admin/units/:unitId/leases", requirePmForWrites("/units/:unitId/leases"), leaseUnderUnitRoutes);
  app.use("/api/v1/admin/units/:unitId/reservations", requirePmForWrites("/units/:unitId/reservations"), reservationUnderUnitRoutes);
  app.use("/api/v1/admin/units/:unitId/assignment", requirePmForWrites("/units/:unitId/assignment"), unitAssignmentRoutes);
  app.use("/api/v1/admin/units/:unitId/fee-settings", requirePmForWrites("/units/:unitId/fee-settings"), unitFeeSettingsRoutes);

  app.use("/api/v1/admin/owners", ownerRoutes);
  app.use("/api/v1/admin/units-of-measure", unitsOfMeasureRoutes);

  app.use(
    "/api/v1/admin/buildings/:buildingId/maintenance-requests",
    requirePmForWrites("/buildings/:buildingId/maintenance-requests"),
    buildingMaintenanceRoutes,
  );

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
