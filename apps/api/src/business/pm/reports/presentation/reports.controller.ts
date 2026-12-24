import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  communicationReminderEffectivenessQuerySchema,
  communicationSmsFailedQuerySchema,
  communicationSmsReportQuerySchema,
  dashboardFinancialsQuerySchema,
  reportRangeQuerySchema,
  stockValuationQuerySchema,
} from "@/validation/admin/report/ReportValidation";
import { REPORTS_HANDLERS, type ReportsHandlers } from "../application/reports";
import {
  DASHBOARD_FINANCIALS_REPORT_ROUTE,
  MAINTENANCE_SUMMARY_REPORT_ROUTE,
  RENT_COLLECTION_REPORT_ROUTE,
  EXPENSES_REPORT_ROUTE,
  OCCUPANCY_VACANCY_REPORT_ROUTE,
  MAINTENANCE_COSTS_REPORT_ROUTE,
  TENANT_HISTORY_REPORT_ROUTE,
  TENANT_STATEMENT_REPORT_ROUTE,
  ACCOUNT_STATEMENT_REPORT_ROUTE,
  MONTHLY_INCOME_REPORT_ROUTE,
  OVERDUE_REPORT_ROUTE,
  OUTSTANDING_REPORT_ROUTE,
  OCCUPANCY_REPORT_ROUTE,
  LEASE_ANALYTICS_REPORT_ROUTE,
  EXPENSE_ANALYSIS_REPORT_ROUTE,
  BUILDING_PERFORMANCE_REPORT_ROUTE,
  STOCK_VALUATION_REPORT_ROUTE,
  UTILITY_PROFIT_REPORT_ROUTE,
  SMS_DELIVERY_REPORT_ROUTE,
  SMS_FAILED_REPORT_ROUTE,
  SMS_BY_BUILDING_REPORT_ROUTE,
  RENT_REMINDER_EFFECTIVENESS_REPORT_ROUTE,
  SMS_EXPORT_REPORT_ROUTE,
  ADMIN_DASHBOARD_ROUTE,
  MANAGER_DASHBOARD_ROUTE,
} from "./reports.routes";

/**
 * THE ADMINISTRATOR'S REPORTS, AND THE ADMINISTRATOR'S AND THE MANAGER'S DASHBOARDS (ADR-060), in their routers' order. The
 * reports of the manager mount are still served by Express (src/routes/admin/report/Report.Routes.ts).
 */
@Controller()
export class ReportsController {
  constructor(@Inject(REPORTS_HANDLERS) private readonly handlers: ReportsHandlers) {}

  /** GET /admin/reports/dashboard-financials. */
  @Input({ query: dashboardFinancialsQuerySchema })
  @Get(DASHBOARD_FINANCIALS_REPORT_ROUTE)
  adminReportDashboardFinancials(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportDashboardFinancials(req as never, res as never);
  }

  /** GET /admin/reports/maintenance-summary. */
  @Input({ query: reportRangeQuerySchema })
  @Get(MAINTENANCE_SUMMARY_REPORT_ROUTE)
  adminReportMaintenanceSummary(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportMaintenanceSummary(req as never, res as never);
  }

  /** GET /admin/reports/rent-collection. */
  @Input({ query: reportRangeQuerySchema })
  @Get(RENT_COLLECTION_REPORT_ROUTE)
  adminReportRentCollection(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportRentCollection(req as never, res as never);
  }

  /** GET /admin/reports/expenses. */
  @Input({ query: reportRangeQuerySchema })
  @Get(EXPENSES_REPORT_ROUTE)
  adminReportExpenses(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportExpenses(req as never, res as never);
  }

  /** GET /admin/reports/occupancy-vacancy. */
  @Input({ query: reportRangeQuerySchema })
  @Get(OCCUPANCY_VACANCY_REPORT_ROUTE)
  adminReportOccupancyVacancy(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportOccupancyVacancy(req as never, res as never);
  }

  /** GET /admin/reports/maintenance-costs. */
  @Input({ query: reportRangeQuerySchema })
  @Get(MAINTENANCE_COSTS_REPORT_ROUTE)
  adminReportMaintenanceCosts(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportMaintenanceCosts(req as never, res as never);
  }

  /** GET /admin/reports/tenant-history. */
  @Input({ query: reportRangeQuerySchema })
  @Get(TENANT_HISTORY_REPORT_ROUTE)
  adminReportTenantHistory(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportTenantHistory(req as never, res as never);
  }

  /** GET /admin/reports/tenant-statement. */
  @Input({ query: reportRangeQuerySchema })
  @Get(TENANT_STATEMENT_REPORT_ROUTE)
  adminReportTenantStatement(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportTenantStatement(req as never, res as never);
  }

  /** GET /admin/reports/account-statement. */
  @Input({ query: reportRangeQuerySchema })
  @Get(ACCOUNT_STATEMENT_REPORT_ROUTE)
  adminReportAccountStatement(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportAccountStatement(req as never, res as never);
  }

  /** GET /admin/reports/monthly-income. */
  @Input({ query: reportRangeQuerySchema })
  @Get(MONTHLY_INCOME_REPORT_ROUTE)
  adminReportMonthlyIncome(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportMonthlyIncome(req as never, res as never);
  }

  /** GET /admin/reports/overdue. */
  @Input({ query: reportRangeQuerySchema })
  @Get(OVERDUE_REPORT_ROUTE)
  adminReportOverdue(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportOverdue(req as never, res as never);
  }

  /** GET /admin/reports/outstanding. */
  @Input({ query: reportRangeQuerySchema })
  @Get(OUTSTANDING_REPORT_ROUTE)
  adminReportOutstanding(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportOutstanding(req as never, res as never);
  }

  /** GET /admin/reports/occupancy. */
  @Input({ query: reportRangeQuerySchema })
  @Get(OCCUPANCY_REPORT_ROUTE)
  adminReportOccupancy(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportOccupancy(req as never, res as never);
  }

  /** GET /admin/reports/lease-analytics. */
  @Input({ query: reportRangeQuerySchema })
  @Get(LEASE_ANALYTICS_REPORT_ROUTE)
  adminReportLeaseAnalytics(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportLeaseAnalytics(req as never, res as never);
  }

  /** GET /admin/reports/expense-analysis. */
  @Input({ query: reportRangeQuerySchema })
  @Get(EXPENSE_ANALYSIS_REPORT_ROUTE)
  adminReportExpenseAnalysis(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportExpenseAnalysis(req as never, res as never);
  }

  /** GET /admin/reports/building-performance. */
  @Input({ query: reportRangeQuerySchema })
  @Get(BUILDING_PERFORMANCE_REPORT_ROUTE)
  adminReportBuildingPerformance(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportBuildingPerformance(req as never, res as never);
  }

  /** GET /admin/reports/stock-valuation. */
  @Input({ query: stockValuationQuerySchema })
  @Get(STOCK_VALUATION_REPORT_ROUTE)
  adminReportStockValuation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportStockValuation(req as never, res as never);
  }

  /** GET /admin/reports/utility-profit. */
  @Get(UTILITY_PROFIT_REPORT_ROUTE)
  adminReportUtilityProfit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportUtilityProfit(req as never, res as never);
  }

  /** GET /admin/reports/communication/sms-delivery. */
  @Input({ query: communicationSmsReportQuerySchema })
  @Get(SMS_DELIVERY_REPORT_ROUTE)
  adminReportCommunicationSmsDelivery(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportCommunicationSmsDelivery(req as never, res as never);
  }

  /** GET /admin/reports/communication/sms-failed. */
  @Input({ query: communicationSmsFailedQuerySchema })
  @Get(SMS_FAILED_REPORT_ROUTE)
  adminReportCommunicationSmsFailed(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportCommunicationSmsFailed(req as never, res as never);
  }

  /** GET /admin/reports/communication/sms-by-building. */
  @Input({ query: communicationSmsReportQuerySchema })
  @Get(SMS_BY_BUILDING_REPORT_ROUTE)
  adminReportCommunicationSmsByBuilding(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportCommunicationSmsByBuilding(req as never, res as never);
  }

  /** GET /admin/reports/communication/rent-reminder-effectiveness. */
  @Input({ query: communicationReminderEffectivenessQuerySchema })
  @Get(RENT_REMINDER_EFFECTIVENESS_REPORT_ROUTE)
  adminReportCommunicationRentReminderEffectiveness(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportCommunicationRentReminderEffectiveness(req as never, res as never);
  }

  /** GET /admin/reports/communication/sms-export. */
  @Input({ query: communicationSmsReportQuerySchema })
  @Get(SMS_EXPORT_REPORT_ROUTE)
  adminReportCommunicationSmsExport(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportCommunicationSmsExport(req as never, res as never);
  }

  /** GET /admin/dashboard. */
  @Get(ADMIN_DASHBOARD_ROUTE)
  getAdminPropertyDashboard(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAdminPropertyDashboard(req as never, res as never);
  }

  /** GET /manager/dashboard. */
  @Get(MANAGER_DASHBOARD_ROUTE)
  getManagerDashboard(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getManagerDashboard(req as never, res as never);
  }
}
