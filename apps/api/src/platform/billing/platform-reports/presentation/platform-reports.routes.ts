/** The paths NestJS serves for the platform's dashboards and reports, written ONCE (ADR-060); src/routes/nest/binders/reports.ts guards them. */
export const PLATFORM_DASHBOARD_OVERVIEW_ROUTE = "api/v1/global/dashboard/overview";
export const PLATFORM_DASHBOARD_ROUTE = "api/v1/global/dashboard/platform";
export const PLATFORM_SUMMARY_REPORT_ROUTE = "api/v1/global/reports/platform-summary";
export const COMPANIES_FINANCIALS_REPORT_ROUTE = "api/v1/global/reports/companies-financials";
