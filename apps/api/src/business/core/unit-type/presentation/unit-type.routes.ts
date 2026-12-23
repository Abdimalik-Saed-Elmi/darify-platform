/**
 * The paths NestJS serves for the Unit Type, written ONCE (issue #105). The controller registers them and the
 * composition root (src/routes/nest/ported-routes.ts) puts each mount's legacy guard chain in front of exactly
 * these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * Both mounts shared one Express router (UnitTypeCompany.Routes.ts), so every route left both together, and with
 * them the router was deleted.
 */
export const UNIT_TYPE_ROUTES = {
  admin: "api/v1/admin/unit-types",
  manager: "api/v1/manager/unit-types",
} as const;

/** POST /unit-types/bulk. Only POST: a GET of /unit-types/bulk is GET /unit-types/:unitTypeId, as on Express. */
export const UNIT_TYPE_BULK_ROUTES = {
  admin: "api/v1/admin/unit-types/bulk",
  manager: "api/v1/manager/unit-types/bulk",
} as const;

/** GET, PUT and DELETE /unit-types/:unitTypeId. */
export const UNIT_TYPE_BY_ID_ROUTES = {
  admin: "api/v1/admin/unit-types/:unitTypeId",
  manager: "api/v1/manager/unit-types/:unitTypeId",
} as const;
