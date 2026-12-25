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

/** ADR-060: the Building reads, on the same three routers; GET by id is BUILDING_BY_ID_ROUTES. */
export const BUILDINGS_ROUTES = {
  admin: "api/v1/admin/buildings",
  manager: "api/v1/manager/buildings",
  branches: "api/v1/admin/branches",
} as const;
export const BUILDING_REPORT_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId/report",
  manager: "api/v1/manager/buildings/:buildingId/report",
  branches: "api/v1/admin/branches/:branchId/report",
} as const;
/** The alias alone has the report under these two names as well (BranchReport.Routes.ts before ADR-060). */
export const BRANCH_REPORTS_ROUTE = "api/v1/admin/branches/:branchId/reports";
export const BRANCH_REPORTS_SUMMARY_ROUTE = "api/v1/admin/branches/:branchId/reports/summary";
export const BUILDING_LOCATION_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId/location",
  manager: "api/v1/manager/buildings/:buildingId/location",
} as const;
/** On the manager mount since 25 December 2026: his own Buildings, and Property Management alone (BuildingBusinessesController.ts). */
export const BUILDING_BUSINESSES_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId/businesses",
  manager: "api/v1/manager/buildings/:buildingId/businesses",
} as const;

/**
 * POST /buildings/upload/:buildingId/image (B2, the cover) and .../gallery (B3), on the same three routers. The
 * /branches alias kept `:buildingId` for these two (Building.Routes.ts registered them before the id switch).
 */
export const BUILDING_PICTURE_ROUTES = {
  cover: {
    admin: "api/v1/admin/buildings/upload/:buildingId/image",
    manager: "api/v1/manager/buildings/upload/:buildingId/image",
    branches: "api/v1/admin/branches/upload/:buildingId/image",
  },
  gallery: {
    admin: "api/v1/admin/buildings/upload/:buildingId/gallery",
    manager: "api/v1/manager/buildings/upload/:buildingId/gallery",
    branches: "api/v1/admin/branches/upload/:buildingId/gallery",
  },
} as const;

/**
 * #109 (B1): POST /buildings - the registration on the admin mount, and the manager router's create stub. The legacy
 * /branches alias's POST is RETIRED (the owner's ruling of 6 Dec: the ownerless registration door), so it has no
 * path here and nothing serves it.
 */
export const BUILDING_CREATE_ROUTES = {
  admin: "api/v1/admin/buildings",
  manager: "api/v1/manager/buildings",
} as const;
