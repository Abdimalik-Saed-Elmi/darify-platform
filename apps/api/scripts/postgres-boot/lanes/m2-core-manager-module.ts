/*
 * THE HARNESS LANE `m2-core-manager-module` (#121): the module half of m2-core-manager.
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
import { buildingUnitsRoutes, managerBuildingCoreRoutes } from "@/routes/admin/building/Building.Routes";
import unitCompanyRoutes from "@/routes/admin/unit/UnitCompany.Routes";
import ownershipUnderUnitRoutes from "@/routes/admin/unit/OwnershipUnderUnit.Routes";

export function mount(app: Express): void {
  // ---- the manager portal, in Manager.Routes.ts's own middleware order and mount order -----
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  // Manager.Routes.ts:71-74 - the specific /units/:unitId/* mounts come BEFORE /units.
  manager.use("/units/:unitId/ownerships", ownershipUnderUnitRoutes);
  manager.use("/units", unitCompanyRoutes);
  manager.use("/buildings", managerBuildingCoreRoutes);
  manager.use("/buildings/:buildingId/units", buildingUnitsRoutes);
  app.use("/api/v1/manager", manager);
}
