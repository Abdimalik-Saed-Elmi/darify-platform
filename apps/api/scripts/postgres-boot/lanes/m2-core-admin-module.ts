/*
 * THE HARNESS LANE `m2-core-admin-module` (#121): the module half of m2-core-admin.
 *
 * #121 split the MIXED lane `m2-core-admin` of lane-mounts.ts (c7af2230) in two: `m2-core-admin-module` mounts the
 * buildings/core module's routers and nothing else, `m2-core-admin-rest` mounts the rest. Each half is
 * that block's mounts, VERBATIM, in that block's order, behind that block's portal middleware; the
 * union of the two route tables is the old lane's table (scripts/p2/lane-split/evidence/split-proof.json). The
 * comparator lane of the same name (scripts/ab-comparator/lanes.ts) compares exactly this half.
 */
import type { Express } from "express";
import { buildingCoreRoutes } from "@/routes/admin/building/Building.Routes";
import ownershipUnderUnitRoutes from "@/routes/admin/unit/OwnershipUnderUnit.Routes";
import buildingBusinessesRoutes from "@/routes/admin/building/BuildingBusinesses.Routes";
import { unitHistoryRoutes } from "@/routes/admin/unit/UnitHandover.Routes";

/**
 * #108: the unit reads of this lane are served by NestJS (src/business/core/unit, through src/routes/nest/ported-routes.ts);
 * their Express routers (Building.Routes.ts buildUnitsRoutes, UnitCompany.Routes.ts) are deleted.
 */
export const ported = [
  "GET /api/v1/admin/units",
  "GET /api/v1/admin/units/:unitId",
  "GET /api/v1/admin/buildings/:buildingId/units",
  "GET /api/v1/admin/buildings/:buildingId/units/:unitId",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-core-admin`, PORTED BY TICKET 66 from origin/m2-core-admin-retake-0735 (6002c6a3): each
   * router mounted DIRECTLY on the app, with no portal-level middleware (only `authenticate` is
   * replaced, by the header middleware every lane uses). Paths: routes/admin/index.ts:148-219.
   */
  app.use("/api/v1/admin/units/:unitId/ownerships", ownershipUnderUnitRoutes);
  app.use("/api/v1/admin/units/:unitId/history", unitHistoryRoutes);
  // #108: /units is served by NestJS; see `ported`.

  app.use("/api/v1/admin/buildings/:buildingId/businesses", buildingBusinessesRoutes);
  app.use("/api/v1/admin/buildings", buildingCoreRoutes);
  // #108: /buildings/:buildingId/units is served by NestJS; see `ported`.
}
