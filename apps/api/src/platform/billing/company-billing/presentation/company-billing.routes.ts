/**
 * The paths NestJS serves for what the platform bills a Company, written ONCE (ADR-060), on the global mount only.
 * src/routes/nest/binders/company-billing.ts puts the guards in front of exactly these paths.
 */
export const COMPANIES_BILLING_ROUTE = "api/v1/global/companies/billing";
export const BILLING_SETTINGS_ROUTE = "api/v1/global/companies/billing/settings";
export const COMPANY_ASSIGN_PLAN_ROUTE = "api/v1/global/companies/:id/assign-plan";
export const COMPANY_EXTEND_MEMBERSHIP_ROUTE = "api/v1/global/companies/:id/extend-membership";
export const COMPANY_MEMBERSHIPS_ROUTE = "api/v1/global/companies/:id/memberships";
export const COMPANY_ONE_TIME_PAYMENT_ROUTE = "api/v1/global/companies/:id/one-time-payment";
export const COMPANY_SUBSCRIPTION_PAYMENT_ROUTE = "api/v1/global/companies/:id/subscription-payment";
export const COMPANY_PAYMENT_MARK_PAID_ROUTE = "api/v1/global/companies/:id/payments/:paymentId/mark-paid";
export const COMPANY_PAY_SUBSCRIPTION_WAAFI_ROUTE = "api/v1/global/companies/:id/pay-subscription-waafi";
export const COMPANY_WAAFI_SETTLE_ROUTE = "api/v1/global/companies/:id/waafi-settle/:referenceId";

export const PLATFORM_PAYMENTS_ROUTE = "api/v1/global/payments";
export const PLATFORM_PAYMENTS_EXPORT_ROUTE = "api/v1/global/payments/export";
export const PLATFORM_PAYMENT_ROUTE = "api/v1/global/payments/:id";
