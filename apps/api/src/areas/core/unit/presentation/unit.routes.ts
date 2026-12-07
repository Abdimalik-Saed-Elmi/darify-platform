/**
 * The paths NestJS serves for the Unit, written ONCE (issue #108). The controller registers them and the
 * composition root (src/routes/nest/ported-routes.ts) puts each mount's legacy guard chain in front of exactly
 * these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * THREE MOUNTS OF ONE EXPRESS ROUTER. Building.Routes.ts built one units router (buildUnitsRoutes, mergeParams)
 * and src/routes/admin/index.ts mounted it at /buildings/:buildingId/units and at the legacy alias
 * /branches/:branchId/units; Manager.Routes.ts mounted it at /buildings/:buildingId/units. Every route left all
 * three together, so no twin stays live on Express.
 */
export const BUILDING_UNITS_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId/units",
  branches: "api/v1/admin/branches/:branchId/units",
  manager: "api/v1/manager/buildings/:buildingId/units",
} as const;

/** POST .../units/bulk. Only POST: a GET of .../units/bulk is GET .../units/:unitId, as on Express. */
export const BUILDING_UNITS_BULK_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId/units/bulk",
  branches: "api/v1/admin/branches/:branchId/units/bulk",
  manager: "api/v1/manager/buildings/:buildingId/units/bulk",
} as const;

/** GET, PUT and DELETE .../units/:unitId. */
export const BUILDING_UNIT_BY_ID_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId/units/:unitId",
  branches: "api/v1/admin/branches/:branchId/units/:unitId",
  manager: "api/v1/manager/buildings/:buildingId/units/:unitId",
} as const;

/**
 * THE COMPANY'S UNITS. UnitCompany.Routes.ts was mounted at /units on both mounts, after the /units/:unitId/*
 * mounts it shares the prefix with (leases, ownerships, handover, history, owners/bootstrap, assignment,
 * fee-settings), which stay on Express and are deeper paths: none of them is one of these.
 */
export const COMPANY_UNITS_ROUTES = {
  admin: "api/v1/admin/units",
  manager: "api/v1/manager/units",
} as const;

/** POST /units/bulk-assign-type (C1). A GET of it is GET /units/:unitId, as on Express. */
export const UNITS_BULK_ASSIGN_TYPE_ROUTES = {
  admin: "api/v1/admin/units/bulk-assign-type",
  manager: "api/v1/manager/units/bulk-assign-type",
} as const;

/** GET /units/:unitId (the Unit page). */
export const COMPANY_UNIT_BY_ID_ROUTES = {
  admin: "api/v1/admin/units/:unitId",
  manager: "api/v1/manager/units/:unitId",
} as const;

/** POST /units/upload/:unitId/image (C2): multer's form-data in front (the composition root's chain). */
export const UNIT_IMAGE_UPLOAD_ROUTES = {
  admin: "api/v1/admin/units/upload/:unitId/image",
  manager: "api/v1/manager/units/upload/:unitId/image",
} as const;

/** POST /units/upload/:unitId/gallery (C3). */
export const UNIT_GALLERY_UPLOAD_ROUTES = {
  admin: "api/v1/admin/units/upload/:unitId/gallery",
  manager: "api/v1/manager/units/upload/:unitId/gallery",
} as const;
