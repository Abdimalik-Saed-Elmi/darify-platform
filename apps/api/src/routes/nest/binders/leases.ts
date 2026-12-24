import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import {
  LEASE_BY_ID_ROUTES,
  LEASE_DOCUMENTS_ROUTES,
  LEASE_SCHEDULES_ROUTES,
  LEASE_TENANTS_ROUTES,
  LEASES_ROUTES,
  RENT_SCHEDULE_BY_ID_ROUTES,
} from "@/business/pm/leases/presentation/leases.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";
const { DELETE, GET, PUT } = RequestMethod;

/** The routes by the admin mount that gated them (requirePmForWrites), each pair bound EXACTLY ONCE, HEAD not of its own. */
const BY_ADMIN_MOUNT: Record<string, (mount: Mount) => BoundRoute[]> = {
  "/leases/:leaseId/lease-tenants": (m) => [{ path: LEASE_TENANTS_ROUTES[m], method: GET }],
  "/leases/:leaseId/schedules": (m) => [{ path: LEASE_SCHEDULES_ROUTES[m], method: GET }],
  "/leases/:leaseId/documents": (m) => [{ path: LEASE_DOCUMENTS_ROUTES[m], method: GET }],
  "/rent-schedules": (m) => [
    { path: RENT_SCHEDULE_BY_ID_ROUTES[m], method: PUT },
    { path: RENT_SCHEDULE_BY_ID_ROUTES[m], method: DELETE },
  ],
  "/leases": (m) => [
    { path: LEASES_ROUTES[m], method: GET },
    { path: LEASE_BY_ID_ROUTES[m], method: GET },
  ],
};
const templatesOf = (routes: BoundRoute[]): string[] => [...new Set(routes.map((r) => r.path))].filter((path) => path.includes(":"));

/**
 * THE READS OF /leases, AND /rent-schedules (ADR-060, lane 2). Express mounted them, in src/routes/admin/index.ts and
 * Manager.Routes.ts, as
 *
 *   /leases/:leaseId/lease-tenants, /schedules, /documents   admin: the mount's guards, then requirePmForWrites(<the mount>)
 *   /rent-schedules, /leases                                 the same
 *   manager                                                  the manager mount's guards, no gate
 *
 * The gate lets every read pass; it is kept in front of them as it stood. The saves of /leases stay on Express.
 *
 * WHICH CHAIN AN UNDECODABLE :param MET: under /leases/:leaseId/... it is in the MOUNT path, decoded before the gate ran, so the
 * mount's guards alone; in /leases/:leaseId and /rent-schedules/:scheduleId it is in the router, after the gate.
 * Their Module (LeasesModule) is registered by ./property.ts, whose routes it also serves.
 */
export const leasesBinder: AreaBinder = {
  area: "lane 2: the reads of leases, and rent schedules",
  modules: () => [],
  bind(ctx) {
    for (const [mount, routesOf] of Object.entries(BY_ADMIN_MOUNT)) {
      const gated = ctx.legacyChain([...ctx.adminChain, requirePmForWrites(mount) as express.RequestHandler]);
      ctx.gateway.use(undecodableParamOf(mount.includes(":") ? ctx.chains.admin : gated, templatesOf(routesOf("admin"))));
      ctx.gateway.use(undecodableParamOf(ctx.chains.manager, templatesOf(routesOf("manager"))));
      ctx.consumer.apply(gated).forRoutes(...routesOf("admin"));
      ctx.consumer.apply(ctx.chains.manager).forRoutes(...routesOf("manager"));
    }
  },
};
