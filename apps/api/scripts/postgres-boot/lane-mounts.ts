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

// ---- m2-financial-manager --------------------------------------------------------------------
import financialRoutes from "@/routes/admin/financial/Financial.Routes";
import { ownerPaymentsRouter } from "@/routes/admin/owner/UnitAssignment.Routes";

// ---- m2-reports-manager ----------------------------------------------------------------------
import reportRoutes from "@/routes/admin/report/Report.Routes";

export const LANES = ["m1c", "m2-core-manager", "m2-financial-manager", "m2-reports-manager"] as const;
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

  if (lane === "m2-financial-manager") {
    /*
     * M2 worker `m2-financial-manager`: THE MONEY LANE SEEN THROUGH THE MANAGER'S SCOPE - the 28
     * read routes of the group `manager/financial`.
     *
     * THIS LANE MOUNTS THE APPLICATION'S ROUTERS WHOLE, and that is a difference from
     * m2-core-manager worth stating. That lane BUILT two routers by hand because importing
     * PropertyOwner.Routes.ts and utility/index.ts whole would have put several hundred unrelated
     * GET registrations into the route table. Here the arithmetic is the other way round:
     * `financialRoutes` carries 27 GET registrations and `ownerPaymentsRouter` carries 1, and those
     * 28 ARE this group's 28 (apps/api/scripts/m2/route-inventory.json, group `manager/financial`).
     * So nothing is subsetted, nothing is re-registered, and the route table the comparator
     * enumerates is the application's own - which also means the 35 WRITE routes inside
     * `financialRoutes` are mounted exactly as the application mounts them and are never requested:
     * M2 is GET-only and every one of this lane's request plans is a GET.
     *
     * THE MIDDLEWARE IS THE APPLICATION'S OWN, in routes/manager/Manager.Routes.ts's own order:
     * `requireWritableCompany`, `checkRole([MANAGER])`, then `requireManagerScope` - and the last of
     * those is the whole reason this lane is the harder half. `requireManagerScope` reads
     * `req.user.buildingIds`, 403s `MANAGER_NO_BUILDING` when it is empty and 404s
     * `BUILDING_NOT_FOUND` when none of those ids is a live Building of the company
     * (utils/manager-scope.ts:26-62), and the financial controllers then narrow by
     * `applyManagerBuildingId`. A manager's scope is therefore a ROW SET - his StaffAssignments -
     * and every id in it differs between the two sides, which is what the comparator's `as`
     * principal resolves per side.
     *
     * `/financial/owner-payments` is mounted BEFORE `/financial`, exactly as Manager.Routes.ts:107-108
     * mounts it: express matches in declaration order, and the other way round `financialRoutes`
     * would answer 404 for it first.
     */
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/financial/owner-payments", ownerPaymentsRouter);
    manager.use("/financial", financialRoutes);
    app.use("/api/v1/manager", manager);
    return;
  }

  if (lane === "m2-reports-manager") {
    /*
     * M2 worker `m2-reports-manager`: THE REPORTS, SEEN THROUGH THE MANAGER'S SCOPE - the 23 read
     * routes of the group `manager/reports` (apps/api/scripts/m2/route-inventory.json).
     *
     * `reportRoutes` (routes/admin/report/Report.Routes.ts) carries 23 GET registrations and NO
     * write route at all, and those 23 ARE this group's 23, so the router is mounted WHOLE: nothing
     * is subsetted, nothing is re-registered, and the route table the comparator enumerates is the
     * application's own.
     *
     * THE MIDDLEWARE IS THE APPLICATION'S OWN, in routes/manager/Manager.Routes.ts:60-62's order:
     * `requireWritableCompany`, `checkRole([MANAGER])`, `requireManagerScope`. The last is what
     * makes a report a different report for a manager: it puts his live Buildings on
     * `req.managerScope`, and every handler then calls `managerReportScope(req, res, companyId,
     * buildingId)` (utils/manager-scope.ts:288), which narrows a report to his buildings and REFUSES
     * a building that is not his. Mounted at `/reports`, exactly as Manager.Routes.ts:109 mounts it.
     */
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/reports", reportRoutes);
    app.use("/api/v1/manager", manager);
    return;
  }

  throw new Error(`unknown harness lane ${JSON.stringify(lane)}; the lanes are ${LANES.join(", ")}`);
}
