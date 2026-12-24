import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { dashboardFinancialsQuerySchema } from "@/validation/admin/report/ReportValidation";
import { MANAGER_FINANCIALS_HANDLERS, type ManagerFinancialsHandlers } from "../application/manager-financials";
import { MANAGER_FINANCIALS_ROUTE } from "./manager-financials.routes";

/** THE MANAGER'S FINANCIALS ON NESTJS (ADR-060): the money of his own Buildings, through the handler its Express router called. */
@Controller()
export class ManagerFinancialsController {
  constructor(@Inject(MANAGER_FINANCIALS_HANDLERS) private readonly handlers: ManagerFinancialsHandlers) {}

  /** GET /manager/financials (getManagerFinancialsOverview). A query the schema refuses is ignored, not answered 400. */
  @Input({ query: dashboardFinancialsQuerySchema })
  @Get(MANAGER_FINANCIALS_ROUTE)
  overview(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getManagerFinancialsOverview(req as never, res as never);
  }
}
