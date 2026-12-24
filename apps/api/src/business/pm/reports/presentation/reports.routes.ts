/**
 * The paths NestJS serves for the reports of the administrator and of the manager, and the two dashboards, written ONCE (ADR-060). The controller
 * registers them and src/routes/nest/binders/reports.ts puts each mount's guards in front of exactly these paths.
 */
const on = <P extends string>(rest: P) => ({ admin: `api/v1/admin/reports${rest}`, manager: `api/v1/manager/reports${rest}` }) as const;

export const DASHBOARD_FINANCIALS_REPORT_ROUTES = on("/dashboard-financials");
export const MAINTENANCE_SUMMARY_REPORT_ROUTES = on("/maintenance-summary");
export const RENT_COLLECTION_REPORT_ROUTES = on("/rent-collection");
export const EXPENSES_REPORT_ROUTES = on("/expenses");
export const OCCUPANCY_VACANCY_REPORT_ROUTES = on("/occupancy-vacancy");
export const MAINTENANCE_COSTS_REPORT_ROUTES = on("/maintenance-costs");
export const TENANT_HISTORY_REPORT_ROUTES = on("/tenant-history");
export const TENANT_STATEMENT_REPORT_ROUTES = on("/tenant-statement");
export const ACCOUNT_STATEMENT_REPORT_ROUTES = on("/account-statement");
export const MONTHLY_INCOME_REPORT_ROUTES = on("/monthly-income");
export const OVERDUE_REPORT_ROUTES = on("/overdue");
export const OUTSTANDING_REPORT_ROUTES = on("/outstanding");
export const OCCUPANCY_REPORT_ROUTES = on("/occupancy");
export const LEASE_ANALYTICS_REPORT_ROUTES = on("/lease-analytics");
export const EXPENSE_ANALYSIS_REPORT_ROUTES = on("/expense-analysis");
export const BUILDING_PERFORMANCE_REPORT_ROUTES = on("/building-performance");
export const STOCK_VALUATION_REPORT_ROUTES = on("/stock-valuation");
export const UTILITY_PROFIT_REPORT_ROUTES = on("/utility-profit");
export const SMS_DELIVERY_REPORT_ROUTES = on("/communication/sms-delivery");
export const SMS_FAILED_REPORT_ROUTES = on("/communication/sms-failed");
export const SMS_BY_BUILDING_REPORT_ROUTES = on("/communication/sms-by-building");
export const RENT_REMINDER_EFFECTIVENESS_REPORT_ROUTES = on("/communication/rent-reminder-effectiveness");
export const SMS_EXPORT_REPORT_ROUTES = on("/communication/sms-export");
export const ADMIN_DASHBOARD_ROUTE = "api/v1/admin/dashboard";
export const MANAGER_DASHBOARD_ROUTE = "api/v1/manager/dashboard";
