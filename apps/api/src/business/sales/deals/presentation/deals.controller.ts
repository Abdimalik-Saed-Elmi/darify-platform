import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { DEALS_HANDLERS, type DealsHandlers } from "../application/deals";
import * as R from "./deals.routes";

/** THE DEALS OF A SALE (ADR-060): the routes Deal.Routes.ts served, in its order. The paper's file is read by the composition root's guards, as it was. */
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

  /** POST /admin/sales/deals/:dealId/reserve. */
  @Post(R.SALES_DEAL_RESERVE_ROUTE)
  reserveSalesDeal(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.reserveSalesDeal(req as never, res as never);
  }

  /** POST /admin/sales/deals/:dealId/withdraw. */
  @Post(R.SALES_DEAL_WITHDRAW_ROUTE)
  withdrawSalesDeal(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.withdrawSalesDeal(req as never, res as never);
  }

  /** POST /admin/sales/deals/:dealId/fall-through. */
  @Post(R.SALES_DEAL_FALL_THROUGH_ROUTE)
  fallThroughSalesDeal(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.fallThroughSalesDeal(req as never, res as never);
  }

  /** POST /admin/sales/deals/:dealId/forfeit. */
  @Post(R.SALES_DEAL_FORFEIT_ROUTE)
  forfeitSalesDeal(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.forfeitSalesDeal(req as never, res as never);
  }

  /** POST /admin/sales/deals/:dealId/start-closing. */
  @Post(R.SALES_DEAL_START_CLOSING_ROUTE)
  startClosingSalesDeal(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.startClosingSalesDeal(req as never, res as never);
  }

  /** POST /admin/sales/deals/:dealId/close. */
  @Post(R.SALES_DEAL_CLOSE_ROUTE)
  closeSalesDeal(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.closeSalesDeal(req as never, res as never);
  }

  /** POST /admin/sales/deals/:dealId/deposit-correction. */
  @Post(R.SALES_DEAL_DEPOSIT_CORRECTION_ROUTE)
  correctSalesDealDeposit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.correctSalesDealDeposit(req as never, res as never);
  }

  /** POST /admin/sales/deals/:dealId/documents. */
  @Post(R.SALES_DEAL_DOCUMENTS_ROUTE)
  attachSalesDealPaper(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.attachSalesDealPaper(req as never, res as never);
  }
}
