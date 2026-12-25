import { RequestMethod } from "@nestjs/common";
import type express from "express";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { AssociationsModule } from "@/business/assoc/associations/associations.module";
import * as A from "@/business/assoc/associations/presentation/associations.routes";
import { LeviesModule } from "@/business/assoc/levies/levies.module";
import * as L from "@/business/assoc/levies/presentation/levies.routes";
import { requireModule } from "@/middlewares/module-switch";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { GET, PATCH, POST } = RequestMethod;

/** AssociationStatement.Routes.ts's routes, in its order; each pair bound EXACTLY ONCE, HEAD not of its own. */
const STATEMENTS: BoundRoute[] = [
  { path: A.ASSOCIATION_OWNER_STATEMENT_ROUTE, method: GET },
  { path: A.ASSOCIATION_STATEMENT_ROUTE, method: GET },
  { path: A.ASSOCIATION_RECONCILIATIONS_ROUTE, method: GET },
  { path: A.ASSOCIATION_RECONCILIATIONS_ROUTE, method: POST },
  { path: A.ASSOCIATION_UNRESOLVED_RECONCILIATIONS_ROUTE, method: GET },
  { path: A.ASSOCIATION_RECONCILIATION_RESOLVE_ROUTE, method: POST },
];

/** Association.Routes.ts's routes, in its order. */
const ASSOCIATIONS: BoundRoute[] = [
  { path: A.ASSOCIATIONS_ROUTE, method: GET },
  { path: A.ASSOCIATIONS_ROUTE, method: POST },
  { path: A.ASSOCIATION_QUOTA_PREVIEW_ROUTE, method: POST },
  { path: A.ASSOCIATION_BUILDING_ATTACH_ROUTE, method: POST },
  { path: A.ASSOCIATION_BUILDING_END_ROUTE, method: POST },
  { path: A.ASSOCIATION_BUILDING_PERIODS_ROUTE, method: GET },
  { path: A.ASSOCIATION_ROUTE, method: GET },
  { path: A.ASSOCIATION_ROUTE, method: PATCH },
  { path: A.ASSOCIATION_MEMBERSHIP_ROUTE, method: POST },
  { path: A.ASSOCIATION_PERIOD_OWNERS_ROUTE, method: GET },
];

/** Levy.Routes.ts's routes, in its order. */
const LEVIES: BoundRoute[] = [
  { path: L.ASSOC_BUDGETS_ROUTE, method: POST },
  { path: L.ASSOC_BUDGETS_ROUTE, method: GET },
  { path: L.ASSOC_BUDGET_CANCEL_ROUTE, method: POST },
  { path: L.ASSOC_LEVY_RUNS_ROUTE, method: POST },
  { path: L.ASSOC_LEVIES_ROUTE, method: GET },
  { path: L.ASSOC_LEVY_EXCLUSIONS_ROUTE, method: POST },
  { path: L.ASSOC_LEVY_EXCLUSIONS_ROUTE, method: GET },
  { path: L.ASSOC_LEVY_NOTICE_ROUTE, method: GET },
];

/** LevyPayment.Routes.ts's routes, in its order. */
const LEVY_PAYMENTS: BoundRoute[] = [
  { path: L.ASSOC_LEVY_PAYMENTS_ROUTE, method: GET },
  { path: L.ASSOC_LEVY_PAYMENTS_ROUTE, method: POST },
  { path: L.ASSOC_LEVY_PAYMENT_CORRECT_ROUTE, method: POST },
  { path: L.ASSOC_LEVY_PAYMENT_RECEIPT_ROUTE, method: GET },
  { path: L.ASSOC_ARREARS_ROUTE, method: GET },
  { path: L.ASSOC_ARREARS_REMINDERS_ROUTE, method: POST },
];

/**
 * ASSOCIATION MANAGEMENT (ADR-060, lane 6), on the admin mount alone. Every route sits behind that mount's guards and then the
 * Module's switch, requireModule("assoc"), which reads no `req.params`. Three of the four Express routers were mounted under
 * /associations and each opened with the switch, so a request was asked it by every router it passed: once for the
 * statements, twice for the associations (as the Building door still does, business-doors.ts), three times for the levy
 * payments; the levies had a mount of their own, /assoc, and one question. The same number is asked here.
 */
export const associationsBinder: AreaBinder = {
  area: "lane 6: associations",
  modules: () => [AssociationsModule.register(), LeviesModule.register()],
  bind(ctx) {
    const asked = (times: number) => ctx.legacyChain([...ctx.adminChain, ...Array.from({ length: times }, () => requireModule("assoc") as express.RequestHandler)]);
    for (const [times, routes] of [[1, STATEMENTS], [2, ASSOCIATIONS], [1, LEVIES], [3, LEVY_PAYMENTS]] as const) {
      const chain = asked(times);
      ctx.gateway.use(undecodableParamOf(chain, [...new Set(routes.map((r) => r.path).filter((path) => path.includes(":")))]));
      ctx.consumer.apply(chain).forRoutes(...routes);
    }
  },
};
