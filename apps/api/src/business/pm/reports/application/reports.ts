/**
 * REPORTS AND DASHBOARDS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express routers called, UNCHANGED and where they were (src/controller/admin/report, admin/dashboard and manager).
 * Each reads the request and writes the response itself, so every check runs in the same order with the same answers. The
 * controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chains are the
 * composition root's (src/routes/nest/binders/reports.ts).
 */
export const REPORTS_HANDLERS = Symbol("REPORTS_HANDLERS");

export type ReportsHandler = (req: never, res: never) => Promise<unknown>;

export interface ReportsHandlers {
  adminReportDashboardFinancials: ReportsHandler;
  adminReportMaintenanceSummary: ReportsHandler;
  adminReportRentCollection: ReportsHandler;
  adminReportExpenses: ReportsHandler;
  adminReportOccupancyVacancy: ReportsHandler;
  adminReportMaintenanceCosts: ReportsHandler;
  adminReportTenantHistory: ReportsHandler;
  adminReportTenantStatement: ReportsHandler;
  adminReportAccountStatement: ReportsHandler;
  adminReportMonthlyIncome: ReportsHandler;
  adminReportOverdue: ReportsHandler;
  adminReportOutstanding: ReportsHandler;
  adminReportOccupancy: ReportsHandler;
  adminReportLeaseAnalytics: ReportsHandler;
  adminReportExpenseAnalysis: ReportsHandler;
  adminReportBuildingPerformance: ReportsHandler;
  adminReportStockValuation: ReportsHandler;
  adminReportUtilityProfit: ReportsHandler;
  adminReportCommunicationSmsDelivery: ReportsHandler;
  adminReportCommunicationSmsFailed: ReportsHandler;
  adminReportCommunicationSmsByBuilding: ReportsHandler;
  adminReportCommunicationRentReminderEffectiveness: ReportsHandler;
  adminReportCommunicationSmsExport: ReportsHandler;
  getAdminPropertyDashboard: ReportsHandler;
  getManagerDashboard: ReportsHandler;
}
