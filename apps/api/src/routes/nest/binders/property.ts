import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import {
  BRANCH_REPORTS_ROUTE,
  BRANCH_REPORTS_SUMMARY_ROUTE,
  BUILDING_BUSINESSES_ROUTES,
  BUILDING_BY_ID_ROUTES,
  BUILDING_LOCATION_ROUTES,
  BUILDING_REPORT_ROUTES,
  BUILDINGS_ROUTES,
} from "@/business/core/building/presentation/building.routes";
import { UNIT_HISTORY_ROUTE, UNIT_OWNERSHIPS_ROUTES } from "@/business/core/ownership-writes/presentation/ownership-writes.routes";
import { UNIT_ASSIGNMENT_ROUTES, UNIT_ASSIGNMENTS_ROUTES, UNIT_FEE_SETTINGS_ROUTES } from "@/business/pm/unit-owner-writes/presentation/unit-owner-writes.routes";
import { PM_BUILDING_ATTACH_ROUTE, PM_BUILDING_END_ROUTE, PM_BUILDING_START_ROUTE, PM_BUILDING_UNITS_ROUTE } from "@/business/pm/building-door/presentation/pm-building-door.routes";
import { LeasesModule } from "@/business/pm/leases/leases.module";
import { TENANT_LEASES_ROUTES, UNIT_LEASES_ROUTES } from "@/business/pm/leases/presentation/leases.routes";
import { ReservationsModule } from "@/business/pm/reservation/reservations.module";
import { UNIT_RESERVATION_LINKS_ROUTE, UNIT_RESERVATIONS_ROUTE } from "@/business/pm/reservation/presentation/reservations.routes";
import { OwnerLoginModule } from "@/platform/owner-login/owner-login.module";
import { PERSON_OWNER_LOGIN_ROUTE } from "@/platform/owner-login/presentation/owner-login.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";
const { GET, POST } = RequestMethod;

/** The routes behind a mount's guards alone, on both mounts. Each pair bound EXACTLY ONCE, HEAD not of its own. */
const coreReadsOf = (mount: Mount): BoundRoute[] => [
  { path: BUILDINGS_ROUTES[mount], method: GET },
  { path: BUILDING_REPORT_ROUTES[mount], method: GET },
  { path: BUILDING_LOCATION_ROUTES[mount], method: GET },
  { path: BUILDING_BY_ID_ROUTES[mount], method: GET },
  { path: BUILDING_BUSINESSES_ROUTES[mount], method: GET },
  { path: UNIT_OWNERSHIPS_ROUTES[mount], method: GET },
];
/** The same, on the admin mount only. */
const ADMIN_ONLY: BoundRoute[] = [
  { path: BUILDINGS_ROUTES.branches, method: GET },
  { path: BUILDING_REPORT_ROUTES.branches, method: GET },
  { path: BRANCH_REPORTS_ROUTE, method: GET },
  { path: BRANCH_REPORTS_SUMMARY_ROUTE, method: GET },
  { path: BUILDING_BY_ID_ROUTES.branches, method: GET },
  { path: UNIT_HISTORY_ROUTE, method: GET },
  { path: PERSON_OWNER_LOGIN_ROUTE, method: POST },
];
/** pm's routes by the admin mount that gated them (requirePmForWrites); the manager mount has the same gates. */
const PM_BY_ADMIN_MOUNT: Record<string, (mount: Mount) => BoundRoute[]> = {
  "/units/:unitId/leases": (m) => [{ path: UNIT_LEASES_ROUTES[m], method: GET }, { path: UNIT_LEASES_ROUTES[m], method: POST }],
  "/units/:unitId/assignment": (m) => [{ path: UNIT_ASSIGNMENT_ROUTES[m], method: GET }],
  "/units/:unitId/fee-settings": (m) => [{ path: UNIT_FEE_SETTINGS_ROUTES[m], method: GET }],
  "/unit-assignments": (m) => [{ path: UNIT_ASSIGNMENTS_ROUTES[m], method: GET }],
  "/tenants/:tenantId/leases": (m) => [{ path: TENANT_LEASES_ROUTES[m], method: GET }],
};
/** pm's routes the manager mount never had, by the admin mount that gated them. */
const PM_ADMIN_ONLY: Record<string, BoundRoute[]> = {
  "/units/:unitId/reservations": [
    { path: UNIT_RESERVATIONS_ROUTE, method: GET },
    { path: UNIT_RESERVATIONS_ROUTE, method: POST },
    { path: UNIT_RESERVATION_LINKS_ROUTE, method: GET },
    { path: UNIT_RESERVATION_LINKS_ROUTE, method: POST },
  ],
  "/pm/buildings/:buildingId": [PM_BUILDING_ATTACH_ROUTE, PM_BUILDING_UNITS_ROUTE, PM_BUILDING_END_ROUTE, PM_BUILDING_START_ROUTE].map((path) => ({ path, method: POST })),
};

/** The :param paths no earlier binder has a step for (binders/building.ts and ownership.ts have the rest, for every method). */
const paramTemplatesOf = (mount: Mount): string[] => [BUILDING_REPORT_ROUTES[mount], BUILDING_LOCATION_ROUTES[mount], BUILDING_BUSINESSES_ROUTES[mount], UNIT_LEASES_ROUTES[mount], TENANT_LEASES_ROUTES[mount]];
const ADMIN_PARAM_TEMPLATES = [...new Set([...ADMIN_ONLY, ...Object.values(PM_ADMIN_ONLY).flat()].map((r) => r.path))].filter(
  (path) => path.includes(":") && path !== BUILDING_BY_ID_ROUTES.branches,
);

/**
 * WHAT WAS LEFT OF BUILDINGS, UNITS, UNIT ASSIGNMENTS, PERSONS, PM'S BUILDING PERIOD AND TENANTS (ADR-060, lane 2).
 * Express mounted them, in src/routes/admin/index.ts and Manager.Routes.ts, as
 *
 *   /buildings (reads), /units/:unitId/ownerships                       the mount's guards, on both mounts
 *   /buildings/:buildingId/businesses                                   the admin mount's guards; since 25 December 2026 also the manager's
 *   /units/:unitId/history, /persons                                    the admin mount's guards
 *   /branches (the old name of /buildings, its five reads)              the admin mount's guards
 *   /units/:unitId/leases, /assignment, /fee-settings, /unit-assignments,
 *   /tenants/:tenantId/leases                                           then requirePmForWrites(<the mount>), on both mounts
 *   /units/:unitId/reservations, /pm/buildings/:buildingId              admin only: then requirePmForWrites(<the mount>)
 *
 * WHICH CHAIN AN UNDECODABLE :param MET: each is in a MOUNT path, decoded before the mount's pm gate ran, or in a router
 * with no middleware of its own - so the mount's guards alone.
 */
export const propertyBinder: AreaBinder = {
  area: "lane 2: the rest of buildings, units, unit assignments, persons, pm's building period and tenants",
  modules: () => [LeasesModule.register(), ReservationsModule.register(), OwnerLoginModule.register()],
  bind(ctx) {
    const gated = (mount: string, chain = ctx.adminChain) => ctx.legacyChain([...chain, requirePmForWrites(mount) as express.RequestHandler]);

    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [...paramTemplatesOf("admin"), ...ADMIN_PARAM_TEMPLATES]));
    ctx.gateway.use(undecodableParamOf(ctx.chains.manager, paramTemplatesOf("manager")));

    ctx.consumer.apply(ctx.chains.admin).forRoutes(...coreReadsOf("admin"), ...ADMIN_ONLY);
    for (const [mount, routesOf] of Object.entries(PM_BY_ADMIN_MOUNT)) {
      ctx.consumer.apply(gated(mount)).forRoutes(...routesOf("admin"));
      ctx.consumer.apply(gated(mount, ctx.managerChain)).forRoutes(...routesOf("manager"));
    }
    for (const [mount, routes] of Object.entries(PM_ADMIN_ONLY)) ctx.consumer.apply(gated(mount)).forRoutes(...routes);
    ctx.consumer.apply(ctx.chains.manager).forRoutes(...coreReadsOf("manager"));
  },
};
