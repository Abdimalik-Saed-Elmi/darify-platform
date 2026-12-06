/*
 * THE HARNESS LANE `m1c` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { type Express } from "express";
import { buildingCoreRoutes, buildingUnitsRoutes } from "@/routes/admin/building/Building.Routes";

export function mount(app: Express): void {
  // ---- M1a / M1c, unchanged -----------------------------------------------------------------
  app.use("/api/v1/admin/buildings", buildingCoreRoutes);
  app.use("/api/v1/admin/buildings/:buildingId/units", buildingUnitsRoutes);
  return;
}
