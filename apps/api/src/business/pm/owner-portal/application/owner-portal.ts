/**
 * THE OWNER'S PORTAL ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/property-owner). Each reads the request
 * and writes the response itself, so every check runs in the same order with the same answers. The controller is given them by
 * token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/owner-portal.ts).
 */
export const OWNER_PORTAL_HANDLERS = Symbol("OWNER_PORTAL_HANDLERS");

export type OwnerPortalHandler = (req: never, res: never) => Promise<unknown>;

export interface OwnerPortalHandlers {
  getPropertyOwnerDashboard: OwnerPortalHandler;
  getPropertyOwnerFinancialsOverview: OwnerPortalHandler;
  listPropertyOwnerUnits: OwnerPortalHandler;
  getPropertyOwnerUnitById: OwnerPortalHandler;
  listPropertyOwnerMaintenanceRequests: OwnerPortalHandler;
  getPropertyOwnerMaintenanceById: OwnerPortalHandler;
  listMyOwnerInvoices: OwnerPortalHandler;
  getMyOwnerInvoice: OwnerPortalHandler;
  listMyOwnerInvoicePayments: OwnerPortalHandler;
  getMyOwnerInvoicePayment: OwnerPortalHandler;
  getOwnerPortalPdfContext: OwnerPortalHandler;
}
