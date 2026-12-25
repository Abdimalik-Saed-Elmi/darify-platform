/**
 * The paths NestJS serves for pm's unit owner writes, written ONCE (issue #207, P3 M05). The controller registers them
 * and the composition root (src/routes/nest/binders/ownership.ts) puts each mount's legacy guard chain in front of
 * exactly these paths:
 *
 *   /admin/units/:unitId/assignment (PUT)        the admin mount's guards, then requirePmForWrites("/units/:unitId/assignment")
 *   /admin/units/:unitId/fee-settings (PUT)      the admin mount's guards, then requirePmForWrites("/units/:unitId/fee-settings")
 *   /admin/units/:unitId/owners/bootstrap (POST) the admin mount's guards
 *   /admin/owners/:ownerId/ownerships/bulk (POST) the admin mount's guards (/owners has no write gate: it writes User)
 *   /manager/... (all four)                      the manager mount's guards (requireManagerScope included), then the same gate on
 *                                                assignment and fee-settings; bootstrap and bulk have none, as on the admin mount
 *
 * (UnitOwnerExtras.Routes.ts, OwnerBootstrap.Routes.ts and Owner.Routes.ts, src/routes/admin/index.ts and
 * Manager.Routes.ts before #207.) ADR-060 moved the reads beside them, GET /units/:unitId/assignment,
 * /units/:unitId/fee-settings and /unit-assignments, behind the same gates (src/routes/nest/binders/property.ts). Every
 * other route of /owners is ../../owners' (src/routes/nest/binders/owners.ts).
 */
export const UNIT_ASSIGNMENTS_ROUTES = {
  admin: "api/v1/admin/unit-assignments",
  manager: "api/v1/manager/unit-assignments",
} as const;

export const UNIT_ASSIGNMENT_ROUTES = {
  admin: "api/v1/admin/units/:unitId/assignment",
  manager: "api/v1/manager/units/:unitId/assignment",
} as const;

export const UNIT_FEE_SETTINGS_ROUTES = {
  admin: "api/v1/admin/units/:unitId/fee-settings",
  manager: "api/v1/manager/units/:unitId/fee-settings",
} as const;

export const UNIT_OWNER_BOOTSTRAP_ROUTES = {
  admin: "api/v1/admin/units/:unitId/owners/bootstrap",
  manager: "api/v1/manager/units/:unitId/owners/bootstrap",
} as const;

export const OWNER_BULK_OWNERSHIPS_ROUTES = {
  admin: "api/v1/admin/owners/:ownerId/ownerships/bulk",
  manager: "api/v1/manager/owners/:ownerId/ownerships/bulk",
} as const;
