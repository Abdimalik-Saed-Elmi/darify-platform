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
  DASHBOARD_FINANCIALS_REPORT_ROUTES,
  MAINTENANCE_SUMMARY_REPORT_ROUTES,
  RENT_COLLECTION_REPORT_ROUTES,
  EXPENSES_REPORT_ROUTES,
  OCCUPANCY_VACANCY_REPORT_ROUTES,
  MAINTENANCE_COSTS_REPORT_ROUTES,
  TENANT_HISTORY_REPORT_ROUTES,
  TENANT_STATEMENT_REPORT_ROUTES,
  ACCOUNT_STATEMENT_REPORT_ROUTES,
  MONTHLY_INCOME_REPORT_ROUTES,
  OVERDUE_REPORT_ROUTES,
  OUTSTANDING_REPORT_ROUTES,
  OCCUPANCY_REPORT_ROUTES,
  LEASE_ANALYTICS_REPORT_ROUTES,
  EXPENSE_ANALYSIS_REPORT_ROUTES,
  BUILDING_PERFORMANCE_REPORT_ROUTES,
  STOCK_VALUATION_REPORT_ROUTES,
  UTILITY_PROFIT_REPORT_ROUTES,
  SMS_DELIVERY_REPORT_ROUTES,
  SMS_FAILED_REPORT_ROUTES,
  SMS_BY_BUILDING_REPORT_ROUTES,
  RENT_REMINDER_EFFECTIVENESS_REPORT_ROUTES,
  SMS_EXPORT_REPORT_ROUTES,
  ADMIN_DASHBOARD_ROUTE,
  MANAGER_DASHBOARD_ROUTE,
} from "./reports.routes";

/**
 * THE REPORTS AND THE DASHBOARD OF THE ADMINISTRATOR AND OF THE MANAGER (ADR-060), in their routers' order. One router
 * served the reports on both mounts. On the manager's, each handler keeps to the manager's Buildings; the Account Statement and the
 * stock valuation carry no Building, and are the whole Company's there too.
 */
@Controller()
export class ReportsController {
  constructor(@Inject(REPORTS_HANDLERS) private readonly handlers: ReportsHandlers) {}

  /** GET /admin/reports/dashboard-financials and /manager/reports/dashboard-financials. */
  @Input({ query: dashboardFinancialsQuerySchema })
  @Get([DASHBOARD_FINANCIALS_REPORT_ROUTES.admin, DASHBOARD_FINANCIALS_REPORT_ROUTES.manager])
  adminReportDashboardFinancials(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportDashboardFinancials(req as never, res as never);
  }

  /** GET /admin/reports/maintenance-summary and /manager/reports/maintenance-summary. */
  @Input({ query: reportRangeQuerySchema })
  @Get([MAINTENANCE_SUMMARY_REPORT_ROUTES.admin, MAINTENANCE_SUMMARY_REPORT_ROUTES.manager])
  adminReportMaintenanceSummary(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportMaintenanceSummary(req as never, res as never);
  }

  /** GET /admin/reports/rent-collection and /manager/reports/rent-collection. */
  @Input({ query: reportRangeQuerySchema })
  @Get([RENT_COLLECTION_REPORT_ROUTES.admin, RENT_COLLECTION_REPORT_ROUTES.manager])
  adminReportRentCollection(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportRentCollection(req as never, res as never);
  }

  /** GET /admin/reports/expenses and /manager/reports/expenses. */
  @Input({ query: reportRangeQuerySchema })
  @Get([EXPENSES_REPORT_ROUTES.admin, EXPENSES_REPORT_ROUTES.manager])
  adminReportExpenses(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportExpenses(req as never, res as never);
  }

  /** GET /admin/reports/occupancy-vacancy and /manager/reports/occupancy-vacancy. */
  @Input({ query: reportRangeQuerySchema })
  @Get([OCCUPANCY_VACANCY_REPORT_ROUTES.admin, OCCUPANCY_VACANCY_REPORT_ROUTES.manager])
  adminReportOccupancyVacancy(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportOccupancyVacancy(req as never, res as never);
  }

  /** GET /admin/reports/maintenance-costs and /manager/reports/maintenance-costs. */
  @Input({ query: reportRangeQuerySchema })
  @Get([MAINTENANCE_COSTS_REPORT_ROUTES.admin, MAINTENANCE_COSTS_REPORT_ROUTES.manager])
  adminReportMaintenanceCosts(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportMaintenanceCosts(req as never, res as never);
  }

  /** GET /admin/reports/tenant-history and /manager/reports/tenant-history. */
  @Input({ query: reportRangeQuerySchema })
  @Get([TENANT_HISTORY_REPORT_ROUTES.admin, TENANT_HISTORY_REPORT_ROUTES.manager])
  adminReportTenantHistory(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportTenantHistory(req as never, res as never);
  }

  /** GET /admin/reports/tenant-statement and /manager/reports/tenant-statement. */
  @Input({ query: reportRangeQuerySchema })
  @Get([TENANT_STATEMENT_REPORT_ROUTES.admin, TENANT_STATEMENT_REPORT_ROUTES.manager])
  adminReportTenantStatement(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportTenantStatement(req as never, res as never);
  }

  /** GET /admin/reports/account-statement and /manager/reports/account-statement. */
  @Input({ query: reportRangeQuerySchema })
  @Get([ACCOUNT_STATEMENT_REPORT_ROUTES.admin, ACCOUNT_STATEMENT_REPORT_ROUTES.manager])
  adminReportAccountStatement(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportAccountStatement(req as never, res as never);
  }

  /** GET /admin/reports/monthly-income and /manager/reports/monthly-income. */
  @Input({ query: reportRangeQuerySchema })
  @Get([MONTHLY_INCOME_REPORT_ROUTES.admin, MONTHLY_INCOME_REPORT_ROUTES.manager])
  adminReportMonthlyIncome(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportMonthlyIncome(req as never, res as never);
  }

  /** GET /admin/reports/overdue and /manager/reports/overdue. */
  @Input({ query: reportRangeQuerySchema })
  @Get([OVERDUE_REPORT_ROUTES.admin, OVERDUE_REPORT_ROUTES.manager])
  adminReportOverdue(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportOverdue(req as never, res as never);
  }

  /** GET /admin/reports/outstanding and /manager/reports/outstanding. */
  @Input({ query: reportRangeQuerySchema })
  @Get([OUTSTANDING_REPORT_ROUTES.admin, OUTSTANDING_REPORT_ROUTES.manager])
  adminReportOutstanding(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportOutstanding(req as never, res as never);
  }

  /** GET /admin/reports/occupancy and /manager/reports/occupancy. */
  @Input({ query: reportRangeQuerySchema })
  @Get([OCCUPANCY_REPORT_ROUTES.admin, OCCUPANCY_REPORT_ROUTES.manager])
  adminReportOccupancy(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportOccupancy(req as never, res as never);
  }

  /** GET /admin/reports/lease-analytics and /manager/reports/lease-analytics. */
  @Input({ query: reportRangeQuerySchema })
  @Get([LEASE_ANALYTICS_REPORT_ROUTES.admin, LEASE_ANALYTICS_REPORT_ROUTES.manager])
  adminReportLeaseAnalytics(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportLeaseAnalytics(req as never, res as never);
  }

  /** GET /admin/reports/expense-analysis and /manager/reports/expense-analysis. */
  @Input({ query: reportRangeQuerySchema })
  @Get([EXPENSE_ANALYSIS_REPORT_ROUTES.admin, EXPENSE_ANALYSIS_REPORT_ROUTES.manager])
  adminReportExpenseAnalysis(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportExpenseAnalysis(req as never, res as never);
  }

  /** GET /admin/reports/building-performance and /manager/reports/building-performance. */
  @Input({ query: reportRangeQuerySchema })
  @Get([BUILDING_PERFORMANCE_REPORT_ROUTES.admin, BUILDING_PERFORMANCE_REPORT_ROUTES.manager])
  adminReportBuildingPerformance(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportBuildingPerformance(req as never, res as never);
  }

  /** GET /admin/reports/stock-valuation and /manager/reports/stock-valuation. */
  @Input({ query: stockValuationQuerySchema })
  @Get([STOCK_VALUATION_REPORT_ROUTES.admin, STOCK_VALUATION_REPORT_ROUTES.manager])
  adminReportStockValuation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportStockValuation(req as never, res as never);
  }

  /** GET /admin/reports/utility-profit and /manager/reports/utility-profit. */
  @Get([UTILITY_PROFIT_REPORT_ROUTES.admin, UTILITY_PROFIT_REPORT_ROUTES.manager])
  adminReportUtilityProfit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportUtilityProfit(req as never, res as never);
  }

  /** GET /admin/reports/communication/sms-delivery and /manager/reports/communication/sms-delivery. */
  @Input({ query: communicationSmsReportQuerySchema })
  @Get([SMS_DELIVERY_REPORT_ROUTES.admin, SMS_DELIVERY_REPORT_ROUTES.manager])
  adminReportCommunicationSmsDelivery(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportCommunicationSmsDelivery(req as never, res as never);
  }

  /** GET /admin/reports/communication/sms-failed and /manager/reports/communication/sms-failed. */
  @Input({ query: communicationSmsFailedQuerySchema })
  @Get([SMS_FAILED_REPORT_ROUTES.admin, SMS_FAILED_REPORT_ROUTES.manager])
  adminReportCommunicationSmsFailed(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportCommunicationSmsFailed(req as never, res as never);
  }

  /** GET /admin/reports/communication/sms-by-building and /manager/reports/communication/sms-by-building. */
  @Input({ query: communicationSmsReportQuerySchema })
  @Get([SMS_BY_BUILDING_REPORT_ROUTES.admin, SMS_BY_BUILDING_REPORT_ROUTES.manager])
  adminReportCommunicationSmsByBuilding(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportCommunicationSmsByBuilding(req as never, res as never);
  }

  /** GET /admin/reports/communication/rent-reminder-effectiveness and /manager/reports/communication/rent-reminder-effectiveness. */
  @Input({ query: communicationReminderEffectivenessQuerySchema })
  @Get([RENT_REMINDER_EFFECTIVENESS_REPORT_ROUTES.admin, RENT_REMINDER_EFFECTIVENESS_REPORT_ROUTES.manager])
  adminReportCommunicationRentReminderEffectiveness(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminReportCommunicationRentReminderEffectiveness(req as never, res as never);
  }

  /** GET /admin/reports/communication/sms-export and /manager/reports/communication/sms-export. */
  @Input({ query: communicationSmsReportQuerySchema })
  @Get([SMS_EXPORT_REPORT_ROUTES.admin, SMS_EXPORT_REPORT_ROUTES.manager])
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
