import { Module, type DynamicModule } from "@nestjs/common";
import {
  adminReportDashboardFinancials,
  adminReportMaintenanceSummary,
  adminReportRentCollection,
  adminReportExpenses,
  adminReportOccupancyVacancy,
  adminReportMaintenanceCosts,
  adminReportTenantHistory,
  adminReportTenantStatement,
  adminReportAccountStatement,
  adminReportMonthlyIncome,
  adminReportOverdue,
  adminReportOutstanding,
  adminReportOccupancy,
  adminReportLeaseAnalytics,
  adminReportExpenseAnalysis,
  adminReportBuildingPerformance,
  adminReportStockValuation,
  adminReportUtilityProfit,
} from "@/controller/admin/report/AdminReportController";
import {
  adminReportCommunicationSmsDelivery,
  adminReportCommunicationSmsFailed,
  adminReportCommunicationSmsByBuilding,
  adminReportCommunicationRentReminderEffectiveness,
  adminReportCommunicationSmsExport,
} from "@/controller/admin/report/AdminCommunicationReportController";
import { getAdminPropertyDashboard } from "@/controller/admin/dashboard/DashboardController";
import { getManagerDashboard } from "@/controller/manager/ManagerController";
import { REPORTS_HANDLERS, type ReportsHandlers } from "./application/reports";
import { ReportsController } from "./presentation/reports.controller";

/** The handlers, bound to the port by token. */
export const reportsHandlers: ReportsHandlers = {
  adminReportDashboardFinancials,
  adminReportMaintenanceSummary,
  adminReportRentCollection,
  adminReportExpenses,
  adminReportOccupancyVacancy,
  adminReportMaintenanceCosts,
  adminReportTenantHistory,
  adminReportTenantStatement,
  adminReportAccountStatement,
  adminReportMonthlyIncome,
  adminReportOverdue,
  adminReportOutstanding,
  adminReportOccupancy,
  adminReportLeaseAnalytics,
  adminReportExpenseAnalysis,
  adminReportBuildingPerformance,
  adminReportStockValuation,
  adminReportUtilityProfit,
  adminReportCommunicationSmsDelivery,
  adminReportCommunicationSmsFailed,
  adminReportCommunicationSmsByBuilding,
  adminReportCommunicationRentReminderEffectiveness,
  adminReportCommunicationSmsExport,
  getAdminPropertyDashboard,
  getManagerDashboard,
} as unknown as ReportsHandlers;

/** THE ADMINISTRATOR'S REPORTS, AND THE ADMINISTRATOR'S AND THE MANAGER'S DASHBOARDS (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class ReportsModule {
  static register(): DynamicModule {
    return {
      module: ReportsModule,
      controllers: [ReportsController],
      providers: [{ provide: REPORTS_HANDLERS, useValue: reportsHandlers }],
    };
  }
}
