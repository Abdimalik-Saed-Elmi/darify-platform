import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type express from "express";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { TenantPortalModule } from "@/business/pm/tenant-portal/tenant-portal.module";
import * as R from "@/business/pm/tenant-portal/presentation/tenant-portal.routes";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { GET, POST } = RequestMethod;

/** The routes TenantPortal.Routes.ts served, in its order, each pair bound EXACTLY ONCE, HEAD not of its own. */
const ROUTES: BoundRoute[] = [
  { path: R.TENANT_DASHBOARD_ROUTE, method: GET },
  { path: R.TENANT_LEASES_ROUTE, method: GET },
  { path: R.TENANT_LEASE_BY_ID_ROUTE, method: GET },
  { path: R.TENANT_LEASE_SCHEDULES_ROUTE, method: GET },
  { path: R.TENANT_LEASE_PAYMENTS_ROUTE, method: GET },
  { path: R.TENANT_MAINTENANCE_REQUESTS_ROUTE, method: GET },
  { path: R.TENANT_UTILITY_BILLS_ROUTE, method: GET },
  { path: R.TENANT_UTILITY_BILL_BY_ID_ROUTE, method: GET },
  { path: R.TENANT_INVOICES_ROUTE, method: GET },
  { path: R.TENANT_PAYMENTS_ROUTE, method: GET },
  { path: R.TENANT_INVOICE_BY_ID_ROUTE, method: GET },
  { path: R.TENANT_INVOICE_PAY_WAAFI_ROUTE, method: POST },
  { path: R.TENANT_INVOICE_WAAFI_STATUS_ROUTE, method: GET },
  { path: R.TENANT_INVOICE_WAAFI_CANCEL_ROUTE, method: POST },
];

/**
 * THE TENANT'S PORTAL (ADR-060, lane 5). Express mounted its router at /api/v1/tenant behind its own three guards, in this order:
 * sign-in, the Company's read-only mode, the TENANT role. Every :param was in that router, so an undecodable one met them first.
 */
export const tenantPortalBinder: AreaBinder = {
  area: "lane 5: the Tenant's portal",
  modules: () => [TenantPortalModule.register()],
  bind(ctx) {
    const portal = ctx.legacyChain([ctx.authn, requireWritableCompany, checkRole([UserRole.TENANT])] as express.RequestHandler[]);
    ctx.gateway.use(undecodableParamOf(portal, ROUTES.map((r) => r.path).filter((path) => path.includes(":"))));
    ctx.consumer.apply(portal).forRoutes(...ROUTES);
  },
};
