/**
 * The paths NestJS serves for the Facility, written ONCE (issue #103). The controller registers them and
 * the composition root (src/routes/nest/ported-routes.ts) puts each mount's legacy guard chain in
 * front of exactly these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * Both mounts shared one Express router (FacilityCompany.Routes.ts), so POST left both together.
 */
export const FACILITY_CREATE_ROUTES = {
  admin: "api/v1/admin/facilities",
  manager: "api/v1/manager/facilities",
} as const;

/** POST /facilities/bulk (#104): the same router served it on both mounts, so it left both together too. */
export const FACILITY_BULK_CREATE_ROUTES = {
  admin: "api/v1/admin/facilities/bulk",
  manager: "api/v1/manager/facilities/bulk",
} as const;
