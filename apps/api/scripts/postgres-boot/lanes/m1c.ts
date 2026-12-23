/*
 * THE HARNESS LANE `m1c` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { type Express } from "express";

/**
 * #108: the two unit reads of this lane are served by NestJS (src/business/core/unit, through
 * src/routes/nest/ported-routes.ts); their Express router (Building.Routes.ts buildUnitsRoutes) is deleted.
 */
export const ported = [
  "GET /api/v1/admin/buildings/:buildingId/units",
  "GET /api/v1/admin/buildings/:buildingId/units/:unitId",
  // ADR-060: the Building reads (src/business/core/building).
  "GET /api/v1/admin/buildings",
  "GET /api/v1/admin/buildings/:buildingId/report",
  "GET /api/v1/admin/buildings/:buildingId/location",
  "GET /api/v1/admin/buildings/:buildingId",
] as const;

export function mount(_app: Express): void {
  // ADR-060: every route of /buildings is served by NestJS; see `ported`.
  // #108: /buildings/:buildingId/units is served by NestJS; see `ported`.
  return;
}
