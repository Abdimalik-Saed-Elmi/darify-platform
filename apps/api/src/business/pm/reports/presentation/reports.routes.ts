/**
 * The paths NestJS serves for the administrator's reports and the two dashboards, written ONCE (ADR-060). The controller
 * registers them and src/routes/nest/binders/reports.ts puts each mount's guards in front of exactly these paths.
 */
export const DASHBOARD_FINANCIALS_REPORT_ROUTE = "api/v1/admin/reports/dashboard-financials";
export const MAINTENANCE_SUMMARY_REPORT_ROUTE = "api/v1/admin/reports/maintenance-summary";
export const RENT_COLLECTION_REPORT_ROUTE = "api/v1/admin/reports/rent-collection";
export const EXPENSES_REPORT_ROUTE = "api/v1/admin/reports/expenses";
export const OCCUPANCY_VACANCY_REPORT_ROUTE = "api/v1/admin/reports/occupancy-vacancy";
export const MAINTENANCE_COSTS_REPORT_ROUTE = "api/v1/admin/reports/maintenance-costs";
export const TENANT_HISTORY_REPORT_ROUTE = "api/v1/admin/reports/tenant-history";
export const TENANT_STATEMENT_REPORT_ROUTE = "api/v1/admin/reports/tenant-statement";
export const ACCOUNT_STATEMENT_REPORT_ROUTE = "api/v1/admin/reports/account-statement";
export const MONTHLY_INCOME_REPORT_ROUTE = "api/v1/admin/reports/monthly-income";
export const OVERDUE_REPORT_ROUTE = "api/v1/admin/reports/overdue";
export const OUTSTANDING_REPORT_ROUTE = "api/v1/admin/reports/outstanding";
export const OCCUPANCY_REPORT_ROUTE = "api/v1/admin/reports/occupancy";
export const LEASE_ANALYTICS_REPORT_ROUTE = "api/v1/admin/reports/lease-analytics";
export const EXPENSE_ANALYSIS_REPORT_ROUTE = "api/v1/admin/reports/expense-analysis";
export const BUILDING_PERFORMANCE_REPORT_ROUTE = "api/v1/admin/reports/building-performance";
export const STOCK_VALUATION_REPORT_ROUTE = "api/v1/admin/reports/stock-valuation";
export const UTILITY_PROFIT_REPORT_ROUTE = "api/v1/admin/reports/utility-profit";
export const SMS_DELIVERY_REPORT_ROUTE = "api/v1/admin/reports/communication/sms-delivery";
export const SMS_FAILED_REPORT_ROUTE = "api/v1/admin/reports/communication/sms-failed";
export const SMS_BY_BUILDING_REPORT_ROUTE = "api/v1/admin/reports/communication/sms-by-building";
export const RENT_REMINDER_EFFECTIVENESS_REPORT_ROUTE = "api/v1/admin/reports/communication/rent-reminder-effectiveness";
export const SMS_EXPORT_REPORT_ROUTE = "api/v1/admin/reports/communication/sms-export";
export const ADMIN_DASHBOARD_ROUTE = "api/v1/admin/dashboard";
export const MANAGER_DASHBOARD_ROUTE = "api/v1/manager/dashboard";
