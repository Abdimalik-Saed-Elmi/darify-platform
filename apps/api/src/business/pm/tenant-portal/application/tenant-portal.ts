/**
 * THE TENANT'S PORTAL ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/tenant). Each reads the request
 * and writes the response itself, so every check runs in the same order with the same answers. The controller is given them by
 * token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/tenant-portal.ts).
 */
export const TENANT_PORTAL_HANDLERS = Symbol("TENANT_PORTAL_HANDLERS");

export type TenantPortalHandler = (req: never, res: never) => Promise<unknown>;

export interface TenantPortalHandlers {
  getTenantDashboard: TenantPortalHandler;
  listTenantLeases: TenantPortalHandler;
  getTenantLease: TenantPortalHandler;
  listTenantLeaseSchedules: TenantPortalHandler;
  listTenantLeasePayments: TenantPortalHandler;
  listTenantMaintenanceRequests: TenantPortalHandler;
  listTenantUtilityBills: TenantPortalHandler;
  getTenantUtilityBill: TenantPortalHandler;
  listTenantInvoices: TenantPortalHandler;
  listTenantPayments: TenantPortalHandler;
  getTenantInvoice: TenantPortalHandler;
  payTenantInvoiceWaafi: TenantPortalHandler;
  getTenantWaafiPaymentStatus: TenantPortalHandler;
  cancelTenantWaafiPayment: TenantPortalHandler;
}
