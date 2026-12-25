/**
 * The paths NestJS serves for Property Management's maintenance requests, written ONCE (issue #163). The controller
 * registers them and the composition root (src/routes/nest/ported-routes.ts) puts each registration's legacy guard
 * chain in front of exactly these paths, so a path cannot be served without its guards by being spelt twice:
 *
 *   /admin/maintenance-requests                         the admin mount's guards, then requirePmForWrites
 *   /manager/maintenance-requests                       the manager mount's guards, then requirePmForWrites
 *   /admin/buildings/:buildingId/maintenance-requests   the admin mount's guards, then requirePmForWrites
 *   /admin/branches/:branchId/maintenance-requests      the same (the legacy alias)
 *   /manager/buildings/:buildingId/maintenance-requests the manager mount's guards, then requirePmForWrites
 *
 * (src/routes/admin/index.ts and src/routes/manager/Manager.Routes.ts, before #163.)
 */
export const MAINTENANCE_COMPANY_ROUTES = {
  admin: "api/v1/admin/maintenance-requests",
  manager: "api/v1/manager/maintenance-requests",
} as const;

export const MAINTENANCE_COMPANY_BY_ID_ROUTES = {
  admin: "api/v1/admin/maintenance-requests/:maintenanceId",
  manager: "api/v1/manager/maintenance-requests/:maintenanceId",
} as const;

/** The costs read: on the company router only (MaintenanceCompany.Routes.ts), so on both mounts' /maintenance-requests. */
export const MAINTENANCE_COSTS_ROUTES = {
  admin: "api/v1/admin/maintenance-requests/:maintenanceId/costs",
  manager: "api/v1/manager/maintenance-requests/:maintenanceId/costs",
} as const;

export const MAINTENANCE_BUILDING_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId/maintenance-requests",
  branches: "api/v1/admin/branches/:branchId/maintenance-requests",
  manager: "api/v1/manager/buildings/:buildingId/maintenance-requests",
} as const;

export const MAINTENANCE_BUILDING_BY_ID_ROUTES = {
  admin: "api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId",
  branches: "api/v1/admin/branches/:branchId/maintenance-requests/:maintenanceId",
  manager: "api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId",
} as const;
