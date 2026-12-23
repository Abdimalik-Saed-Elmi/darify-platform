/*
 * THE HARNESS LANE `m2-core-manager-rest` (#121): everything of m2-core-manager that is not the module.
 *
 * #121 split the MIXED lane `m2-core-manager` of lane-mounts.ts (c7af2230) in two: `m2-core-manager-module` mounts the
 * buildings/core module's routers and nothing else, `m2-core-manager-rest` mounts the rest. Each half is
 * that block's mounts, VERBATIM, in that block's order, behind that block's portal middleware; the
 * union of the two route tables is the old lane's table (scripts/p2/lane-split/evidence/split-proof.json). The
 * comparator lane of the same name (scripts/ab-comparator/lanes.ts) compares exactly this half.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";
import { getPropertyOwnerUnitById, listPropertyOwnerUnits } from "@/controller/property-owner/PropertyOwnerController";
import { getUnitBillingContext, getUnitPendingBills, listOccupiedUnitsForBilling } from "@/controller/utility/UtilityPortalController";
import { getUnitStatementReminderContextHandler } from "@/controller/utility/UnitStatementReminderController";

/*
 * #163: the two maintenance-request reads of /manager/buildings/:buildingId this lane compares are served by NestJS
 * (src/business/pm/maintenance, through src/routes/nest/ported-routes.ts); their Express router
 * (BuildingMaintenance.Routes.ts) is deleted. serve-aggregate.ts adds these claims to the route table (ported-claims.ts).
 */
export const ported = [
  "GET /api/v1/manager/buildings/:buildingId/maintenance-requests",
  "GET /api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId",
  // #189: the Units of Measure read (UnitsOfMeasure.Routes.ts is deleted).
  "GET /api/v1/manager/units-of-measure",
  // ADR-060: pm's reads under a Unit (src/routes/nest/binders/property.ts).
  "GET /api/v1/manager/units/:unitId/leases",
  "GET /api/v1/manager/units/:unitId/assignment",
  "GET /api/v1/manager/units/:unitId/fee-settings",
  // ADR-060: the reads of Owners (src/routes/nest/binders/owners.ts; Owner.Routes.ts is deleted).
  "GET /api/v1/manager/owners",
  "GET /api/v1/manager/owners/:ownerId/ledger",
  "GET /api/v1/manager/owners/:ownerId/summary",
  "GET /api/v1/manager/owners/:ownerId/units",
  "GET /api/v1/manager/owners/:ownerId",
  // #233: the utility portal's providers (src/business/utility/portal-settings).
  "GET /api/v1/utility/my-companies",
] as const;

export function mount(app: Express): void {
  // ---- the manager portal, in Manager.Routes.ts's own middleware order and mount order -----
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  // ADR-060: /units/:unitId/leases, /assignment and /fee-settings are served by NestJS; see `ported`.
  // ADR-060: /owners is served by NestJS; see `ported`.
  // #163: /buildings/:buildingId/maintenance-requests is served by NestJS; see `ported`.
  // #189: /units-of-measure is served by NestJS; see `ported`.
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
  // #233: /my-companies is served by NestJS; see `ported`.
  utility.get("/occupied-units", listOccupiedUnitsForBilling);
  utility.get("/units/:unitId/pending-bills", getUnitPendingBills);
  utility.get("/units/:unitId/statement-reminder-context", getUnitStatementReminderContextHandler);
  utility.get("/units/:unitId/billing-context", getUnitBillingContext);
  app.use("/api/v1/utility", utility);
}
