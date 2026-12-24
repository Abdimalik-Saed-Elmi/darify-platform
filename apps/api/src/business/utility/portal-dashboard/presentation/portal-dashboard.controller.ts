import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { utilityDashboardQuerySchema } from "@/validation/utility/UtilityValidation";
import { PORTAL_DASHBOARD_HANDLERS, type PortalDashboardHandlers } from "../application/portal-dashboard";
import { UTILITY_DASHBOARD_ROUTE } from "./portal-dashboard.routes";

/** THE SERVICE PROVIDER PORTAL'S DASHBOARD (ADR-060), from src/routes/utility/index.ts, which serves the rest of the portal. */
@Controller()
export class PortalDashboardController {
  constructor(@Inject(PORTAL_DASHBOARD_HANDLERS) private readonly handlers: PortalDashboardHandlers) {}

  /** GET /utility/dashboard. */
  @Input({ query: utilityDashboardQuerySchema })
  @Get(UTILITY_DASHBOARD_ROUTE)
  getUtilityDashboard(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUtilityDashboard(req as never, res as never);
  }
}
