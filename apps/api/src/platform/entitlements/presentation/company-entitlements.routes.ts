/**
 * The paths NestJS serves for a Company's Module switches, written ONCE (ADR-060), on the global mount only.
 * src/routes/nest/binders/platform-settings.ts puts the guards in front of exactly these paths.
 */
export const COMPANY_ENTITLEMENTS_ROUTE = "api/v1/global/entitlements/companies/:companyId";
export const COMPANY_ENTITLEMENT_ROUTE = "api/v1/global/entitlements/companies/:companyId/:capability";
