import express from "express";
import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { TillModule } from "@/business/shop/till/till.module";
import {
  POS_CATALOG_ROUTES,
  POS_LEDGERS_ROUTES,
  POS_LEDGER_BY_TENANT_ROUTES,
  POS_LEDGER_PAYMENTS_ROUTES,
  POS_SALES_ROUTES,
  POS_SALE_BY_ID_ROUTES,
  POS_SALE_VOID_ROUTES,
  POS_TENANT_UNITS_ROUTES,
} from "@/business/shop/till/presentation/till.routes";
import { requireManagerTenantVisible, requireManagerVisibleTenantIds } from "@/utils/manager-scope";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";
const { DELETE, GET, POST } = RequestMethod;

/** The routes behind the mount's guards alone, on either mount, each pair bound EXACTLY ONCE, HEAD not of its own. */
const plainRoutesOf = (mount: Mount): BoundRoute[] => [
  { path: POS_CATALOG_ROUTES[mount], method: GET },
  { path: POS_SALES_ROUTES[mount], method: GET },
  { path: POS_SALE_BY_ID_ROUTES[mount], method: GET },
  { path: POS_SALE_VOID_ROUTES[mount], method: POST },
  { path: POS_SALE_BY_ID_ROUTES[mount], method: DELETE },
];

type RouteGuard<On extends string> = { on: On; guard: express.RequestHandler };
const tenantInPath = requireManagerTenantVisible((req) => req.params.tenantId) as express.RequestHandler;

/**
 * SECURITY #26 (owner's ruling, 6 Dec 2026): the routes that name one Tenant refuse a Tenant outside the manager's Buildings;
 * SECURITY #150 item 3: the Shop Accounts list is narrowed to the Tenants he may see. A guard of the route, not a call in the
 * handler, because shop code may not import pm. They run after the manager mount's guards, on the manager mount only: an
 * administrator never meets them. (The reads of sales are narrowed in the handler, by the Building of the sale's Unit.)
 */
const TILL_MANAGER_GUARDS: ReadonlyArray<RouteGuard<keyof ReturnType<typeof tenantRoutesOf>>> = [
  { on: "GET /pos/tenant-units/:tenantId", guard: tenantInPath },
  { on: "GET /pos/ledger/:tenantId", guard: tenantInPath },
  { on: "POST /pos/ledger/:tenantId/payments", guard: tenantInPath },
  { on: "POST /pos/sales", guard: requireManagerTenantVisible((req) => req.body?.tenantId) as express.RequestHandler },
  { on: "GET /pos/ledger", guard: requireManagerVisibleTenantIds as express.RequestHandler },
];
function tenantRoutesOf(mount: Mount) {
  return {
    "GET /pos/tenant-units/:tenantId": { path: POS_TENANT_UNITS_ROUTES[mount], method: GET },
    "GET /pos/ledger/:tenantId": { path: POS_LEDGER_BY_TENANT_ROUTES[mount], method: GET },
    "POST /pos/ledger/:tenantId/payments": { path: POS_LEDGER_PAYMENTS_ROUTES[mount], method: POST },
    "POST /pos/sales": { path: POS_SALES_ROUTES[mount], method: POST },
    "GET /pos/ledger": { path: POS_LEDGERS_ROUTES[mount], method: GET },
  } satisfies Record<string, BoundRoute>;
}

/**
 * Each of the routes with its one guard, which stands on the route as in Manager.Routes.ts: a chain is built with `use`, which
 * gives a bare guard no req.params. A route with no guard would be served with no chain at all, so it stops the start-up.
 */
export function guardedRoutesOf<On extends string>(routes: Record<On, BoundRoute>, guards: ReadonlyArray<RouteGuard<On>>) {
  return (Object.keys(routes) as On[]).map((on) => {
    const own = guards.filter((g) => g.on === on);
    if (own.length !== 1) throw new Error(`binders/till.ts: ${on} has ${own.length} guards, expected 1`);
    return { route: routes[on], guard: express.Router().all(`/${routes[on].path}`, own[0].guard) };
  });
}
const paramTemplatesOf = (mount: Mount): string[] =>
  [...new Set([...plainRoutesOf(mount), ...Object.values(tenantRoutesOf(mount))].map((r) => r.path))].filter((path) => path.includes(":"));

/**
 * THE TILL AND THE SHOP ACCOUNTS (ADR-060, lane 3). Pos.Routes.ts was mounted at /pos on both mounts, behind the mount's guards
 * alone on the admin mount, and behind TILL_MANAGER_GUARDS too on the manager mount. The routers decoded every :param before
 * those, so an undecodable one meets the mount's guards alone.
 */
export const tillBinder: AreaBinder = {
  area: "lane 3: the till and the Shop Accounts",
  modules: () => [TillModule.register()],
  bind(ctx) {
    for (const mount of ["admin", "manager"] as const) {
      ctx.gateway.use(undecodableParamOf(ctx.chains[mount], paramTemplatesOf(mount)));
      ctx.consumer.apply(ctx.chains[mount]).forRoutes(...plainRoutesOf(mount));
    }
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...Object.values(tenantRoutesOf("admin")));
    for (const { route, guard } of guardedRoutesOf(tenantRoutesOf("manager"), TILL_MANAGER_GUARDS)) {
      ctx.consumer.apply(ctx.legacyChain([...ctx.managerChain, guard])).forRoutes(route);
    }
  },
};
