import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { DEALS_HANDLERS, type DealsHandlers } from "../application/deals";
import * as R from "./deals.routes";

/** THE DEALS OF A SALE (ADR-060): the list, one deal and a new offer, in Deal.Routes.ts's order. Its other routes take or give back a deposit, or end the deal, and stay on Express for now. */
@Controller()
export class DealsController {
  constructor(@Inject(DEALS_HANDLERS) private readonly handlers: DealsHandlers) {}

  /** GET /admin/sales/deals. */
  @Get(R.SALES_DEALS_ROUTE)
  listSalesDeals(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listSalesDeals(req as never, res as never);
  }

  /** POST /admin/sales/deals. */
  @Post(R.SALES_DEALS_ROUTE)
  createSalesOffer(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createSalesOffer(req as never, res as never);
  }

  /** GET /admin/sales/deals/:dealId. */
  @Get(R.SALES_DEAL_ROUTE)
  getSalesDeal(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSalesDeal(req as never, res as never);
  }
}
