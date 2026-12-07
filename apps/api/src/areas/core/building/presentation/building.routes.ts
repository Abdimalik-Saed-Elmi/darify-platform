/**
 * The paths NestJS serves for the Building edits, written ONCE (issue #107). The controller registers them
 * and the composition root (src/routes/nest/ported-routes.ts) puts each mount's legacy guard chain in front
 * of exactly these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * One Express factory (Building.Routes.ts buildCoreRoutes) built three routers from the same handlers: the
 * canonical /buildings on the admin and manager mounts, and the legacy /branches alias (`:branchId`) on the
 * admin mount. A route leaves all three together, so no twin stays live on Express.
 */
export const BUILDING_TOGGLE_STATUS_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId/toggle-status",
  manager: "api/v1/manager/buildings/:buildingId/toggle-status",
  branches: "api/v1/admin/branches/:branchId/toggle-status",
} as const;

/** DELETE /buildings/:buildingId (B6), on the same three routers. */
export const BUILDING_BY_ID_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId",
  manager: "api/v1/manager/buildings/:buildingId",
  branches: "api/v1/admin/branches/:branchId",
} as const;
