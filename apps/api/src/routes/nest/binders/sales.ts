import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { readTenancyEncumbrance } from "@/business/pm/tenancy-encumbrance";
import { DealsModule } from "@/business/sales/deals/deals.module";
import * as D from "@/business/sales/deals/presentation/deals.routes";
import type { ListingsHandlers } from "@/business/sales/listings/application/listings";
import { ListingsModule } from "@/business/sales/listings/listings.module";
import * as L from "@/business/sales/listings/presentation/listings.routes";
import { makeSalesController } from "@/business/sales/sales.controller";
import * as H from "@/business/sales/title-holds/presentation/title-holds.routes";
import { TitleHoldsModule } from "@/business/sales/title-holds/title-holds.module";
import { requireModule } from "@/middlewares/module-switch";
import { singleFileUpload } from "@/middlewares/uploadMiddleware";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { GET, PATCH, POST } = RequestMethod;

/**
 * This is the one place sales and Property Management meet for a listing: the handlers are given pm's tenancy reader as a plain
 * function, so a listing can say "sold subject to a tenancy until D" without sales reading pm (ADR-041(c)) or core answering
 * occupancy (ADR-005).
 */
export const salesController = makeSalesController({ readEncumbrance: (unit) => readTenancyEncumbrance(unit) });

/** Sales.Routes.ts's routes, in its order, each pair bound EXACTLY ONCE, HEAD not of its own. */
const LISTINGS: BoundRoute[] = [
  { path: L.SALES_BUILDING_ATTACHMENT_ROUTE, method: POST },
  { path: L.SALES_BUILDING_ATTACHMENT_ROUTE, method: PATCH },
  { path: L.SALES_LISTINGS_ROUTE, method: GET },
  { path: L.SALES_LISTINGS_ROUTE, method: POST },
  { path: L.SALES_LISTING_ROUTE, method: GET },
  { path: L.SALES_LISTING_ROUTE, method: PATCH },
  { path: L.SALES_LISTING_STATE_ROUTE, method: POST },
];

/** Deal.Routes.ts's, the signed paper apart because its file is read before the handler; then Title.Routes.ts's. */
const DEALS: BoundRoute[] = [
  { path: D.SALES_DEALS_ROUTE, method: GET },
  { path: D.SALES_DEALS_ROUTE, method: POST },
  { path: D.SALES_DEAL_ROUTE, method: GET },
  { path: D.SALES_DEAL_RESERVE_ROUTE, method: POST },
  { path: D.SALES_DEAL_WITHDRAW_ROUTE, method: POST },
  { path: D.SALES_DEAL_FALL_THROUGH_ROUTE, method: POST },
  { path: D.SALES_DEAL_FORFEIT_ROUTE, method: POST },
  { path: D.SALES_DEAL_START_CLOSING_ROUTE, method: POST },
  { path: D.SALES_DEAL_CLOSE_ROUTE, method: POST },
  { path: D.SALES_DEAL_DEPOSIT_CORRECTION_ROUTE, method: POST },
];
const DEAL_PAPER: BoundRoute = { path: D.SALES_DEAL_DOCUMENTS_ROUTE, method: POST };
const TITLE_HOLDS: BoundRoute[] = [
  { path: H.SALES_DOUBLE_SALE_ROUTE, method: GET },
  { path: H.SALES_DOUBLE_SALE_ROUTE, method: POST },
  { path: H.SALES_HOLDS_ROUTE, method: GET },
  { path: H.SALES_HOLD_ROUTE, method: GET },
  { path: H.SALES_HOLD_PRINT_ROUTE, method: GET },
  { path: H.SALES_HOLD_RESOLVE_ROUTE, method: POST },
];

const withParams = (routes: readonly BoundRoute[]) => [...new Set(routes.map((r) => r.path).filter((path) => path.includes(":")))];

/**
 * REAL ESTATE SALES (ADR-060, lane 6), on the admin mount only: its guards, then the sales Module switch. /sales/deals and
 * /sales/title passed the /sales router's switch and then their own router's, so the switch is asked twice there, as on Express.
 * No guard here reads `req.params`; one that cannot be decoded is refused before the paper's file is read, as on Express.
 * The title chain and a Unit's inventory periods are ./sales-title.ts's, the Building's door ./business-doors.ts's.
 */
export const salesBinder: AreaBinder = {
  area: "lane 6: Real Estate sales",
  modules: () => [ListingsModule.register(salesController as unknown as ListingsHandlers), DealsModule.register(), TitleHoldsModule.register()],
  bind(ctx) {
    const sales = requireModule("sales") as express.RequestHandler;
    const once = ctx.legacyChain([...ctx.adminChain, sales]);
    const twice = ctx.legacyChain([...ctx.adminChain, sales, sales]);
    ctx.gateway.use(undecodableParamOf(once, withParams(LISTINGS)));
    ctx.gateway.use(undecodableParamOf(twice, withParams([...DEALS, DEAL_PAPER, ...TITLE_HOLDS])));
    ctx.consumer.apply(once).forRoutes(...LISTINGS);
    ctx.consumer.apply(twice).forRoutes(...DEALS);
    ctx.consumer.apply(ctx.legacyChain([...ctx.adminChain, sales, sales, singleFileUpload as express.RequestHandler])).forRoutes(DEAL_PAPER);
    ctx.consumer.apply(twice).forRoutes(...TITLE_HOLDS);
  },
};
