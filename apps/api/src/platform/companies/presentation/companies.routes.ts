/**
 * The paths NestJS serves for platform staff's Companies, written ONCE (ADR-060), on the global mount only.
 * src/routes/nest/binders/companies.ts puts the guards in front of exactly these paths.
 */
export const COMPANY_SETUP_ROUTE = "api/v1/global/company/setup";
export const COMPANY_TIME_ZONES_ROUTE = "api/v1/global/company/timezones";
export const COMPANIES_ROUTE = "api/v1/global/company/get";
export const COMPANY_ROUTE = "api/v1/global/company/get-by-id/:id";
export const COMPANY_UPDATE_ROUTE = "api/v1/global/company/update/:id";
export const COMPANY_LOGO_ROUTE = "api/v1/global/company/upload/:id/logo";
export const COMPANY_DOCUMENT_ROUTE = "api/v1/global/company/upload/:id/document";
export const COMPANY_DELETE_ROUTE = "api/v1/global/company/delete/:id";
export const COMPANY_STATUS_ROUTE = "api/v1/global/company/toggle-status/:id";
export const COMPANY_REPORT_ROUTE = "api/v1/global/company/report/:id";
export const COMPANY_ANALYTICS_ROUTE = "api/v1/global/company/analytics/:id";
export const COMPANIES_ANALYTICS_ROUTE = "api/v1/global/company/analytics";
export const COMPANY_BRANCHES_ROUTE = "api/v1/global/company/branches/:id";
