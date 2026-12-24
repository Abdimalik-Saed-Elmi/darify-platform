/** The paths NestJS serves for this portal, written ONCE (ADR-060); src/routes/nest/binders/owner-portal.ts guards them. */
export const OWNER_DASHBOARD_ROUTE = "api/v1/property-owner/dashboard";
export const OWNER_FINANCIALS_ROUTE = "api/v1/property-owner/financials";
export const OWNER_UNITS_ROUTE = "api/v1/property-owner/units";
export const OWNER_UNIT_BY_ID_ROUTE = "api/v1/property-owner/units/:unitId";
export const OWNER_MAINTENANCE_REQUESTS_ROUTE = "api/v1/property-owner/maintenance-requests";
export const OWNER_MAINTENANCE_REQUEST_BY_ID_ROUTE = "api/v1/property-owner/maintenance-requests/:maintenanceId";
export const MY_OWNER_INVOICES_ROUTE = "api/v1/property-owner/owner-invoices";
export const MY_OWNER_INVOICE_BY_ID_ROUTE = "api/v1/property-owner/owner-invoices/:ownerInvoiceId";
export const MY_OWNER_INVOICE_PAYMENTS_ROUTE = "api/v1/property-owner/owner-invoice-payments";
export const MY_OWNER_INVOICE_PAYMENT_BY_ID_ROUTE = "api/v1/property-owner/owner-invoice-payments/:paymentId";
export const OWNER_PDF_CONTEXT_ROUTE = "api/v1/property-owner/pdf-context";
