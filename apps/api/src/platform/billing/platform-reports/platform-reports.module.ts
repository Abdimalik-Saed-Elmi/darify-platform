import { Module, type DynamicModule } from "@nestjs/common";
import { getGlobalDashboardOverview } from "@/controller/global/dashboard/DashboardController";
import { getPlatformDashboard } from "@/controller/global/dashboard/PlatformDashboardController";
import { globalReportPlatformSummary, globalReportCompaniesFinancials } from "@/controller/global/report/GlobalReportController";
import { PLATFORM_REPORTS_HANDLERS, type PlatformReportsHandlers } from "./application/platform-reports";
import { PlatformReportsController } from "./presentation/platform-reports.controller";

/** The handlers, bound to the port by token. */
export const platformReportsHandlers: PlatformReportsHandlers = {
  getGlobalDashboardOverview,
  getPlatformDashboard,
  globalReportPlatformSummary,
  globalReportCompaniesFinancials,
} as unknown as PlatformReportsHandlers;

/** THE PLATFORM'S DASHBOARDS AND REPORTS (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class PlatformReportsModule {
  static register(): DynamicModule {
    return {
      module: PlatformReportsModule,
      controllers: [PlatformReportsController],
      providers: [{ provide: PLATFORM_REPORTS_HANDLERS, useValue: platformReportsHandlers }],
    };
  }
}
