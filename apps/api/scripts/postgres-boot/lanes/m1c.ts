/*
 * THE HARNESS LANE `m1c` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { type Express } from "express";
import { buildingCoreRoutes } from "@/routes/admin/building/Building.Routes";

/**
 * #108: the two unit reads of this lane are served by NestJS (src/business/core/unit, through
 * src/routes/nest/ported-routes.ts); their Express router (Building.Routes.ts buildUnitsRoutes) is deleted.
 */
export const ported = ["GET /api/v1/admin/buildings/:buildingId/units", "GET /api/v1/admin/buildings/:buildingId/units/:unitId"] as const;

export function mount(app: Express): void {
  // ---- M1a / M1c, unchanged -----------------------------------------------------------------
  app.use("/api/v1/admin/buildings", buildingCoreRoutes);
  // #108: /buildings/:buildingId/units is served by NestJS; see `ported`.
  return;
}
