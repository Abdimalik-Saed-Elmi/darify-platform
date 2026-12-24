import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { globalReportRangeQuerySchema } from "@/validation/admin/report/ReportValidation";
import { PLATFORM_REPORTS_HANDLERS, type PlatformReportsHandlers } from "../application/platform-reports";
import {
  PLATFORM_DASHBOARD_OVERVIEW_ROUTE,
  PLATFORM_DASHBOARD_ROUTE,
  PLATFORM_SUMMARY_REPORT_ROUTE,
  COMPANIES_FINANCIALS_REPORT_ROUTE,
} from "./platform-reports.routes";

/** THE PLATFORM'S DASHBOARDS AND REPORTS (ADR-060), for platform staff on the global mount, in their routers' order. */
@Controller()
export class PlatformReportsController {
  constructor(@Inject(PLATFORM_REPORTS_HANDLERS) private readonly handlers: PlatformReportsHandlers) {}

  /** GET /global/dashboard/overview. */
  @Get(PLATFORM_DASHBOARD_OVERVIEW_ROUTE)
  getGlobalDashboardOverview(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getGlobalDashboardOverview(req as never, res as never);
  }

  /** GET /global/dashboard/platform. */
  @Get(PLATFORM_DASHBOARD_ROUTE)
  getPlatformDashboard(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPlatformDashboard(req as never, res as never);
  }

  /** GET /global/reports/platform-summary. */
  @Get(PLATFORM_SUMMARY_REPORT_ROUTE)
  globalReportPlatformSummary(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.globalReportPlatformSummary(req as never, res as never);
  }

  /** GET /global/reports/companies-financials. */
  @Input({ query: globalReportRangeQuerySchema })
  @Get(COMPANIES_FINANCIALS_REPORT_ROUTE)
  globalReportCompaniesFinancials(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.globalReportCompaniesFinancials(req as never, res as never);
  }
}
