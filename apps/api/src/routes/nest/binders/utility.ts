import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type express from "express";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { BulkBillsModule } from "@/business/utility/bulk-bills/bulk-bills.module";
import * as B from "@/business/utility/bulk-bills/presentation/bulk-bills.routes";
import { PortalBillsModule } from "@/business/utility/portal-bills/portal-bills.module";
import * as P from "@/business/utility/portal-bills/presentation/portal-bills.routes";
import { ServiceProvidersModule } from "@/business/utility/service-providers/service-providers.module";
import * as S from "@/business/utility/service-providers/presentation/service-providers.routes";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { DELETE, GET, POST, PUT } = RequestMethod;

/** The routes of the service provider portal, in src/routes/utility/index.ts's order, each pair bound EXACTLY ONCE, HEAD not of its own. */
const PORTAL: BoundRoute[] = [
  { path: P.PORTAL_BUILDINGS_ROUTE, method: GET },
  { path: P.PORTAL_OCCUPIED_UNITS_ROUTE, method: GET },
  { path: P.PORTAL_UNIT_PENDING_BILLS_ROUTE, method: GET },
  { path: P.PORTAL_UNIT_STATEMENT_CONTEXT_ROUTE, method: GET },
  { path: P.PORTAL_UNIT_STATEMENT_SEND_ROUTE, method: POST },
  { path: P.PORTAL_UNIT_BILLING_CONTEXT_ROUTE, method: GET },
  { path: P.PORTAL_BILLS_ROUTE, method: GET },
  { path: P.PORTAL_BILLS_BULK_ROUTE, method: POST },
  { path: P.PORTAL_BILLS_ROUTE, method: POST },
  { path: P.PORTAL_BILL_ROUTE, method: GET },
  { path: P.PORTAL_BILL_ROUTE, method: PUT },
  { path: P.PORTAL_BILL_SEND_ROUTE, method: POST },
  { path: P.PORTAL_BILL_MARK_PAID_ROUTE, method: POST },
  { path: P.PORTAL_BILL_SEND_CONTEXT_ROUTE, method: GET },
  { path: P.PORTAL_BILL_REMINDER_CONTEXT_ROUTE, method: GET },
  { path: P.PORTAL_BILL_REMINDER_SEND_ROUTE, method: POST },
  { path: P.PORTAL_BILL_ROUTE, method: DELETE },
];

/** UtilityCompany.Routes.ts's routes, in its order. */
const PROVIDERS: BoundRoute[] = [
  { path: S.SERVICE_PROVIDERS_ROUTE, method: GET },
  { path: S.ASSIGNABLE_USERS_ROUTE, method: GET },
  { path: S.SERVICE_PROVIDERS_ROUTE, method: POST },
  { path: S.SERVICE_PROVIDER_ROUTE, method: GET },
  { path: S.SERVICE_PROVIDER_ROUTE, method: PUT },
  { path: S.SERVICE_PROVIDER_ROUTE, method: DELETE },
  { path: S.SERVICE_PROVIDER_USERS_ROUTE, method: GET },
  { path: S.SERVICE_PROVIDER_USERS_ROUTE, method: POST },
  { path: S.SERVICE_PROVIDER_USER_ROUTE, method: PUT },
  { path: S.SERVICE_PROVIDER_USER_ROUTE, method: DELETE },
];

/** BulkUtilityBill.Routes.ts's routes, in its order. */
const BULK_BILLS: BoundRoute[] = [
  { path: B.BULK_BILLS_CONTEXT_ROUTE, method: GET },
  { path: B.BULK_BILLS_ROUTE, method: GET },
  { path: B.BULK_BILLS_ROUTE, method: POST },
  { path: B.BULK_BILL_PAYMENT_CANCEL_ROUTE, method: POST },
  { path: B.BULK_BILL_ROUTE, method: GET },
  { path: B.BULK_BILL_PAYMENTS_ROUTE, method: POST },
  { path: B.BULK_BILL_CANCEL_ROUTE, method: POST },
];

const withParams = (routes: readonly BoundRoute[]) => [...new Set(routes.map((r) => r.path).filter((path) => path.includes(":")))];

/**
 * UTILITIES (ADR-060, lane 6). The portal sits behind its own three guards, as its Express router did: sign-in, a Company that
 * may still write, the UTILITY_ADMIN role. The Service Providers and the Bulk Bills sit behind the admin mount's guards and
 * nothing more: they are the utility area, not Property Management's, so no module gate stood in front of them. No guard here
 * reads `req.params`. /assignable-users and /context also match their router's /:id; each group is one binding, so a request
 * for them runs its chain once.
 */
export const utilityBinder: AreaBinder = {
  area: "lane 6: utilities",
  modules: () => [PortalBillsModule.register(), ServiceProvidersModule.register(), BulkBillsModule.register()],
  bind(ctx) {
    const portal = ctx.legacyChain([ctx.authn, requireWritableCompany, checkRole([UserRole.UTILITY_ADMIN])] as express.RequestHandler[]);
    ctx.gateway.use(undecodableParamOf(portal, withParams(PORTAL)));
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, withParams([...PROVIDERS, ...BULK_BILLS])));
    ctx.consumer.apply(portal).forRoutes(...PORTAL);
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...PROVIDERS);
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...BULK_BILLS);
  },
};
