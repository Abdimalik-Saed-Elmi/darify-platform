/** The paths NestJS serves for this portal, written ONCE (ADR-060); src/routes/nest/binders/tenant-portal.ts guards them. */
export const TENANT_DASHBOARD_ROUTE = "api/v1/tenant/dashboard";
export const TENANT_LEASES_ROUTE = "api/v1/tenant/leases";
export const TENANT_LEASE_BY_ID_ROUTE = "api/v1/tenant/leases/:leaseId";
export const TENANT_LEASE_SCHEDULES_ROUTE = "api/v1/tenant/leases/:leaseId/schedules";
export const TENANT_LEASE_PAYMENTS_ROUTE = "api/v1/tenant/leases/:leaseId/payments";
export const TENANT_MAINTENANCE_REQUESTS_ROUTE = "api/v1/tenant/maintenance-requests";
export const TENANT_UTILITY_BILLS_ROUTE = "api/v1/tenant/utility-bills";
export const TENANT_UTILITY_BILL_BY_ID_ROUTE = "api/v1/tenant/utility-bills/:billId";
export const TENANT_INVOICES_ROUTE = "api/v1/tenant/invoices";
export const TENANT_PAYMENTS_ROUTE = "api/v1/tenant/payments";
export const TENANT_INVOICE_BY_ID_ROUTE = "api/v1/tenant/invoices/:invoiceId";
export const TENANT_INVOICE_PAY_WAAFI_ROUTE = "api/v1/tenant/invoices/:invoiceId/pay-waafi";
export const TENANT_INVOICE_WAAFI_STATUS_ROUTE = "api/v1/tenant/invoices/:invoiceId/waafi-status/:referenceId";
export const TENANT_INVOICE_WAAFI_CANCEL_ROUTE = "api/v1/tenant/invoices/:invoiceId/waafi-cancel/:referenceId";
