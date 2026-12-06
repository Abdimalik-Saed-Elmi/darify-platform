/**
 * The paths NestJS serves for the Facility, written ONCE (issue #103). The controller registers them and
 * the composition root (src/routes/nest/PortedRoutes.module.ts) puts each mount's legacy guard chain in
 * front of exactly these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * Both mounts shared one Express router (FacilityCompany.Routes.ts), so POST left both together.
 */
export const FACILITY_CREATE_ROUTES = {
  admin: "api/v1/admin/facilities",
  manager: "api/v1/manager/facilities",
} as const;
