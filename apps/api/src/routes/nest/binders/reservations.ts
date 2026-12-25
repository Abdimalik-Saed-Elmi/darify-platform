import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { reservationLinkLimiter } from "@/lib/route-limiters";
import { LEASE_TENANT_BY_ID_ROUTES } from "@/business/pm/leases/presentation/leases.routes";
import {
  RESERVATION_BY_ID_ROUTE,
  RESERVATION_CONVERT_ROUTE,
  RESERVATION_FORFEIT_ROUTE,
  RESERVATION_LINK_PAGE_ROUTE,
  RESERVATION_LINK_REVOKE_ROUTE,
  RESERVATION_REFUND_ROUTE,
  RESERVATIONS_ROUTE,
} from "@/business/pm/reservation/presentation/reservations.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { DELETE, GET, POST, PUT } = RequestMethod;

/** Every registration of /admin/reservations, each pair bound EXACTLY ONCE, HEAD not of its own. */
const RESERVATION_ROUTES: BoundRoute[] = [
  { path: RESERVATION_LINK_REVOKE_ROUTE, method: POST },
  { path: RESERVATIONS_ROUTE, method: GET },
  { path: RESERVATION_BY_ID_ROUTE, method: GET },
  { path: RESERVATION_REFUND_ROUTE, method: POST },
  { path: RESERVATION_CONVERT_ROUTE, method: POST },
  { path: RESERVATION_FORFEIT_ROUTE, method: POST },
];
const leaseTenantRoutesOf = (mount: "admin" | "manager"): BoundRoute[] => [
  { path: LEASE_TENANT_BY_ID_ROUTES[mount], method: PUT },
  { path: LEASE_TENANT_BY_ID_ROUTES[mount], method: DELETE },
];

/**
 * RESERVATIONS, THE TENANTS OF A LEASE BY ID, AND THE PUBLIC RESERVATION LINK (ADR-060, lane 2). Express mounted them as
 *
 *   /admin/reservations             the admin mount's guards, then requirePmForWrites("/reservations")
 *   /admin/lease-tenants            the admin mount's guards, then requirePmForWrites("/lease-tenants")
 *   /manager/lease-tenants          the manager mount's guards, then the same gate
 *   /auth/reservation-link/:token   no sign-in: reservationLinkLimiter alone, the same instance and count
 *
 * WHICH CHAIN AN UNDECODABLE :param MET: the first three have theirs in the router, so after the gate. The link's failed at
 * the route itself, before its limiter: the app's own front and no more.
 * Their Modules are registered by ./property.ts, whose routes the same Modules serve.
 */
export const reservationsBinder: AreaBinder = {
  area: "lane 2: reservations, lease tenants by id and the public reservation link",
  modules: () => [],
  bind(ctx) {
    const gated = (mount: string) => ctx.legacyChain([...ctx.adminChain, requirePmForWrites(mount) as express.RequestHandler]);
    const reservations = gated("/reservations");
    const leaseTenants = gated("/lease-tenants");
    const managerLeaseTenants = ctx.legacyChain([...ctx.managerChain, requirePmForWrites("/lease-tenants") as express.RequestHandler]);

    ctx.gateway.use(undecodableParamOf(reservations, RESERVATION_ROUTES.map((r) => r.path).filter((path) => path.includes(":"))));
    ctx.gateway.use(undecodableParamOf(leaseTenants, [LEASE_TENANT_BY_ID_ROUTES.admin]));
    ctx.gateway.use(undecodableParamOf(managerLeaseTenants, [LEASE_TENANT_BY_ID_ROUTES.manager]));
    ctx.gateway.use(undecodableParamOf(ctx.legacyChain([]), [RESERVATION_LINK_PAGE_ROUTE]));

    ctx.consumer.apply(reservations).forRoutes(...RESERVATION_ROUTES);
    ctx.consumer.apply(leaseTenants).forRoutes(...leaseTenantRoutesOf("admin"));
    ctx.consumer.apply(managerLeaseTenants).forRoutes(...leaseTenantRoutesOf("manager"));
    ctx.consumer.apply(ctx.legacyChain([reservationLinkLimiter as express.RequestHandler])).forRoutes({ path: RESERVATION_LINK_PAGE_ROUTE, method: GET });
  },
};
