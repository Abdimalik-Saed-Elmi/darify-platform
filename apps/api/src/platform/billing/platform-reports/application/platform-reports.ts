/**
 * THE PLATFORM'S DASHBOARDS AND REPORTS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express routers called, UNCHANGED and where they were (src/controller/global).
 * Each reads the request and writes the response itself, so every check runs in the same order with the same answers. The
 * controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chains are the
 * composition root's (src/routes/nest/binders/reports.ts).
 */
export const PLATFORM_REPORTS_HANDLERS = Symbol("PLATFORM_REPORTS_HANDLERS");

export type PlatformReportsHandler = (req: never, res: never) => Promise<unknown>;

export interface PlatformReportsHandlers {
  getGlobalDashboardOverview: PlatformReportsHandler;
  getPlatformDashboard: PlatformReportsHandler;
  globalReportPlatformSummary: PlatformReportsHandler;
  globalReportCompaniesFinancials: PlatformReportsHandler;
}
