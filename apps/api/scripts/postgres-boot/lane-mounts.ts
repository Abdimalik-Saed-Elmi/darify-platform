/*
 * THE HARNESS'S MOUNTS, ONE LANE AT A TIME.
 *
 * serve-aggregate.ts serves the APPLICATION'S OWN routers at the APPLICATION'S OWN paths - that is
 * the whole value of the harness, and the reason a PASS from the comparator above it is a statement
 * about the application rather than about a reimplementation. What changes between workers is WHICH
 * routers, so the mounting is a lane here instead of an edit to the server.
 *
 *   m1c              - M1a/M1c's two admin routers, UNCHANGED. Adding lanes must not move M1c, and
 *                      this function is byte-for-byte the two `app.use` lines it has always had.
 *   m2-core-manager  - M2 worker `m2-core-manager`: the 27 read routes of manager/buildings,
 *                      manager/units, manager/owners, manager/units-of-measure,
 *                      property-owner/units, utility/units, utility/my-companies and
 *                      utility/occupied-units, at the paths src/index.ts, Manager.Routes.ts,
 *                      PropertyOwner.Routes.ts and utility/index.ts mount them.
 *   m2-settings      - M2 lane `m2-settings`: the 15 read routes of global/settings (9) and
 *                      utility/settings (6). integrationSettingsRoutes, emailTemplatesRoutes,
 *                      settings-integration.Routes and pdf.Routes are the APPLICATION'S OWN routers,
 *                      imported whole (none of them calls `authenticate` itself; their write
 *                      registrations are mounted too, and the comparator issues and enumerates GETs
 *                      only). settingsRoutes.ts is NOT imported whole, because it calls the real
 *                      `authenticate` (a JWT check) on its own router: its three GET handlers are
 *                      registered here, by import, at its own paths, behind its own
 *                      authorize(GLOBAL_ADMIN) - so a request to /settings/integrations/* passes
 *                      through that authorize exactly as it does in routes/global/index.ts, where
 *                      /settings is mounted first. Likewise GET /utility/settings is the
 *                      application's own getUtilitySettings at utility/index.ts's path, behind its
 *                      requireWritableCompany and checkRole([UTILITY_ADMIN]).
 *   m2-inventory     - M2 lane `m2-inventory`: the 18 read routes of admin/inventory and
 *                      manager/inventory. ONE router, the application's own Inventory.Routes.ts,
 *                      mounted twice: under admin/index.ts's router-level middleware
 *                      (requireWritableCompany, authorize(ADMIN)) and under Manager.Routes.ts's
 *                      (requireWritableCompany, checkRole([MANAGER]), requireManagerScope), in each
 *                      file's own order. `authenticate` is replaced by the header middleware exactly
 *                      as for every other lane. The router's WRITE registrations are mounted too
 *                      (it is imported whole); the comparator issues GETs only and enumerates GETs.
 *
 * WHAT IS HARNESS IN THE m2-core-manager LANE, declared here rather than left to be discovered:
 *
 *   1. `authenticate` is replaced, exactly as in M1c: the real middleware verifies a JWT and
 *      hydrates req.user from the database. serve-aggregate.ts sets req.user from headers instead.
 *      NOTHING ELSE about the request changes - and in particular `checkRole` and
 *      `requireManagerScope` are the APPLICATION'S OWN middleware, mounted here in the application's
 *      own order, because a manager's building scope is precisely what this lane exists to compare.
 *      `requireWritableCompany` is mounted too; it is a pass-through for every non-mutating method
 *      (middlewares/company-access.ts:12-15), so on a GET-only lane it is the real one doing the
 *      real nothing.
 *   2. Two routers are BUILT HERE rather than imported: PropertyOwner.Routes.ts and
 *      utility/index.ts register their handlers directly on their top-level router, alongside ~40
 *      other routes and every write route in those portals. Importing them whole would put several
 *      hundred GET registrations into the route table, and the comparator fails a run where any read
 *      route has no request plan - so the coverage claim would be unmeetable and the WRITE routes the
 *      owner excluded from M2 by name would be mounted. These two routers therefore register THE
 *      APPLICATION'S OWN HANDLER FUNCTIONS, by import, at THE APPLICATION'S OWN PATHS, with the
 *      application's own `checkRole`. No handler, validation or service is re-implemented; what is
 *      harness is the subset, and the subset is these eight groups.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";

// ---- m1c -------------------------------------------------------------------------------------
import { buildingCoreRoutes, buildingUnitsRoutes } from "@/routes/admin/building/Building.Routes";

// ---- m2-core-manager -------------------------------------------------------------------------
import {
  managerBuildingCoreRoutes,
  buildingMaintenanceRoutes,
} from "@/routes/admin/building/Building.Routes";
import unitCompanyRoutes from "@/routes/admin/unit/UnitCompany.Routes";
import ownershipUnderUnitRoutes from "@/routes/admin/unit/OwnershipUnderUnit.Routes";
import leaseUnderUnitRoutes from "@/routes/admin/lease/LeaseUnderUnit.Routes";
import {
  assignmentRouter as unitAssignmentRoutes,
  feeSettingsRouter as unitFeeSettingsRoutes,
} from "@/routes/admin/owner/UnitOwnerExtras.Routes";
import ownerRoutes from "@/routes/admin/owner/Owner.Routes";
import unitsOfMeasureRoutes from "@/routes/admin/inventory/UnitsOfMeasure.Routes";
import {
  getPropertyOwnerUnitById,
  listPropertyOwnerUnits,
} from "@/controller/property-owner/PropertyOwnerController";
import {
  getUnitBillingContext,
  getUnitPendingBills,
  listMyUtilityCompanies,
  listOccupiedUnitsForBilling,
} from "@/controller/utility/UtilityPortalController";
import { getUnitStatementReminderContextHandler } from "@/controller/utility/UnitStatementReminderController";

// ---- m2-settings ----------------------------------------------------------------------------
import { authorize } from "@/middlewares/auth";
import {
  exportSystemConfig,
  getSystemHealth,
  getSystemSettings,
} from "@/controller/global/settings/SettingsController";
import integrationSettingsRoutes from "@/routes/global/integrationSettingsRoutes";
import emailTemplatesRoutes from "@/routes/global/email-templates.Routes";
import { getUtilitySettings } from "@/controller/utility/UtilityPortalController";
import utilitySettingsIntegrationRoutes from "@/routes/utility/settings-integration.Routes";
import utilityPdfRoutes from "@/routes/utility/pdf.Routes";

// ---- m2-inventory ----------------------------------------------------------------------------
import inventoryRoutes from "@/routes/admin/inventory/Inventory.Routes";

export const LANES = ["m1c", "m2-core-manager", "m2-settings", "m2-inventory"] as const;
export type Lane = (typeof LANES)[number];

export function mountLane(app: Express, lane: string): void {
  if (lane === "m1c") {
    // ---- M1a / M1c, unchanged -----------------------------------------------------------------
    app.use("/api/v1/admin/buildings", buildingCoreRoutes);
    app.use("/api/v1/admin/buildings/:buildingId/units", buildingUnitsRoutes);
    return;
  }

  if (lane === "m2-core-manager") {
    // ---- the manager portal, in Manager.Routes.ts's own middleware order and mount order -----
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    // Manager.Routes.ts:71-74 - the specific /units/:unitId/* mounts come BEFORE /units.
    manager.use("/units/:unitId/leases", leaseUnderUnitRoutes);
    manager.use("/units/:unitId/ownerships", ownershipUnderUnitRoutes);
    manager.use("/units/:unitId/assignment", unitAssignmentRoutes);
    manager.use("/units/:unitId/fee-settings", unitFeeSettingsRoutes);
    manager.use("/owners", ownerRoutes);
    manager.use("/units", unitCompanyRoutes);
    manager.use("/buildings", managerBuildingCoreRoutes);
    manager.use("/buildings/:buildingId/units", buildingUnitsRoutes);
    manager.use("/buildings/:buildingId/maintenance-requests", buildingMaintenanceRoutes);
    manager.use("/units-of-measure", unitsOfMeasureRoutes);
    app.use("/api/v1/manager", manager);

    // ---- the property-owner portal: the two unit reads, at PropertyOwner.Routes.ts's paths ----
    const propertyOwner = Router();
    propertyOwner.use(requireWritableCompany);
    propertyOwner.use(checkRole([UserRole.PROPERTY_OWNER]));
    propertyOwner.get("/units", listPropertyOwnerUnits);
    propertyOwner.get("/units/:unitId", getPropertyOwnerUnitById);
    app.use("/api/v1/property-owner", propertyOwner);

    // ---- the utility portal: the five reads of these groups, at utility/index.ts's paths ------
    const utility = Router();
    utility.use(requireWritableCompany);
    utility.use(checkRole([UserRole.UTILITY_ADMIN]));
    utility.get("/my-companies", listMyUtilityCompanies);
    utility.get("/occupied-units", listOccupiedUnitsForBilling);
    utility.get("/units/:unitId/pending-bills", getUnitPendingBills);
    utility.get("/units/:unitId/statement-reminder-context", getUnitStatementReminderContextHandler);
    utility.get("/units/:unitId/billing-context", getUnitBillingContext);
    app.use("/api/v1/utility", utility);
    return;
  }

  if (lane === "m2-settings") {
    // ---- routes/global/index.ts: authenticate (harness), authorize(GLOBAL_ADMIN), then the mounts
    // in that file's own order - /settings first, then /settings/integrations, /settings/email-templates.
    const global = Router();
    global.use(authorize(UserRole.GLOBAL_ADMIN));
    const settings = Router();
    // settingsRoutes.ts:14-15 - its own authenticate (harness) and authorize(GLOBAL_ADMIN).
    settings.use(authorize(UserRole.GLOBAL_ADMIN));
    settings.get("/system", getSystemSettings);
    settings.get("/health", getSystemHealth);
    settings.get("/export", exportSystemConfig);
    global.use("/settings", settings);
    global.use("/settings/integrations", integrationSettingsRoutes);
    global.use("/settings/email-templates", emailTemplatesRoutes);
    app.use("/api/v1/global", global);

    // ---- routes/utility/index.ts:41-52, in that file's own order -------------------------------
    const utility = Router();
    utility.use(requireWritableCompany);
    utility.use(checkRole([UserRole.UTILITY_ADMIN]));
    utility.get("/settings", getUtilitySettings);
    utility.use("/settings", utilitySettingsIntegrationRoutes);
    utility.use("/settings/pdf", utilityPdfRoutes);
    app.use("/api/v1/utility", utility);
    return;
  }

  if (lane === "m2-inventory") {
    // admin/index.ts:98-104 then :218 - authenticate (harness), requireWritableCompany, authorize(ADMIN).
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/inventory", inventoryRoutes);
    app.use("/api/v1/admin", admin);

    // Manager.Routes.ts:59-62 then its `/inventory` mount - the manager scope is the app's own.
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/inventory", inventoryRoutes);
    app.use("/api/v1/manager", manager);
    return;
  }

  throw new Error(`unknown harness lane ${JSON.stringify(lane)}; the lanes are ${LANES.join(", ")}`);
}
