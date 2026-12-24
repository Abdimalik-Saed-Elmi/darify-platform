import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { holdListSchema, holdResolveSchema } from "@/validation/admin/sales/TitleValidation";
import { TITLE_HOLDS_HANDLERS, type TitleHoldsHandlers } from "../application/title-holds";
import * as R from "./title-holds.routes";

/** THE DOUBLE-SALE CHECK AND ITS HOLDS (ADR-060): the routes Title.Routes.ts served, in its order. */
@Controller()
export class TitleHoldsController {
  constructor(@Inject(TITLE_HOLDS_HANDLERS) private readonly handlers: TitleHoldsHandlers) {}

  /** GET /admin/sales/title/deals/:dealId/double-sale. */
  @Get(R.SALES_DOUBLE_SALE_ROUTE)
  previewDoubleSale(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.previewDoubleSale(req as never, res as never);
  }

  /** POST /admin/sales/title/deals/:dealId/double-sale. */
  @Post(R.SALES_DOUBLE_SALE_ROUTE)
  checkDoubleSale(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.checkDoubleSale(req as never, res as never);
  }

  /** GET /admin/sales/title/holds. */
  @Input({ query: holdListSchema })
  @Get(R.SALES_HOLDS_ROUTE)
  listHolds(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listHolds(req as never, res as never);
  }

  /** GET /admin/sales/title/holds/:holdId. */
  @Get(R.SALES_HOLD_ROUTE)
  getHold(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getHold(req as never, res as never);
  }

  /** GET /admin/sales/title/holds/:holdId/print. */
  @Get(R.SALES_HOLD_PRINT_ROUTE)
  printHold(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.printHold(req as never, res as never);
  }

  /** POST /admin/sales/title/holds/:holdId/resolve. */
  @Input({ body: holdResolveSchema })
  @Post(R.SALES_HOLD_RESOLVE_ROUTE)
  resolveHold(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.resolveHold(req as never, res as never);
  }
}
