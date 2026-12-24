import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type express from "express";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { OwnerPortalModule } from "@/business/pm/owner-portal/owner-portal.module";
import * as R from "@/business/pm/owner-portal/presentation/owner-portal.routes";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { GET } = RequestMethod;

/** The routes PropertyOwner.Routes.ts served, in its order, each pair bound EXACTLY ONCE, HEAD not of its own. */
const ROUTES: BoundRoute[] = [
  { path: R.OWNER_DASHBOARD_ROUTE, method: GET },
  { path: R.OWNER_FINANCIALS_ROUTE, method: GET },
  { path: R.OWNER_UNITS_ROUTE, method: GET },
  { path: R.OWNER_UNIT_BY_ID_ROUTE, method: GET },
  { path: R.OWNER_MAINTENANCE_REQUESTS_ROUTE, method: GET },
  { path: R.OWNER_MAINTENANCE_REQUEST_BY_ID_ROUTE, method: GET },
  { path: R.MY_OWNER_INVOICES_ROUTE, method: GET },
  { path: R.MY_OWNER_INVOICE_BY_ID_ROUTE, method: GET },
  { path: R.MY_OWNER_INVOICE_PAYMENTS_ROUTE, method: GET },
  { path: R.MY_OWNER_INVOICE_PAYMENT_BY_ID_ROUTE, method: GET },
  { path: R.OWNER_PDF_CONTEXT_ROUTE, method: GET },
];

/**
 * THE OWNER'S PORTAL (ADR-060, lane 5), reads only. Express mounted its router at /api/v1/property-owner behind its own three
 * guards, in this order: sign-in, the Company's read-only mode, the PROPERTY_OWNER role. Every :param was in that router, so an
 * undecodable one met them first.
 */
export const ownerPortalBinder: AreaBinder = {
  area: "lane 5: the Owner's portal",
  modules: () => [OwnerPortalModule.register()],
  bind(ctx) {
    const portal = ctx.legacyChain([ctx.authn, requireWritableCompany, checkRole([UserRole.PROPERTY_OWNER])] as express.RequestHandler[]);
    ctx.gateway.use(undecodableParamOf(portal, ROUTES.map((r) => r.path).filter((path) => path.includes(":"))));
    ctx.consumer.apply(portal).forRoutes(...ROUTES);
  },
};
