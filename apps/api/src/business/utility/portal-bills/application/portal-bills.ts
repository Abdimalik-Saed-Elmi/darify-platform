/**
 * THE SERVICE PROVIDER PORTAL'S UNITS AND BILLS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/utility). Each reads
 * the request and writes the response itself, so every check runs in the same order with the same answers. The controller is
 * given them by token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/utility.ts).
 */
export const PORTAL_BILLS_HANDLERS = Symbol("PORTAL_BILLS_HANDLERS");

export type PortalBillsHandler = (req: never, res: never) => Promise<unknown>;

export interface PortalBillsHandlers {
  listPropertyBuildings: PortalBillsHandler;
  listOccupiedUnitsForBilling: PortalBillsHandler;
  getUnitPendingBills: PortalBillsHandler;
  getUnitStatementReminderContextHandler: PortalBillsHandler;
  sendUnitPendingStatementHandler: PortalBillsHandler;
  getUnitBillingContext: PortalBillsHandler;
  listUtilityBills: PortalBillsHandler;
  createBulkUtilityBills: PortalBillsHandler;
  createUtilityBill: PortalBillsHandler;
  getUtilityBill: PortalBillsHandler;
  updateUtilityBill: PortalBillsHandler;
  sendUtilityBill: PortalBillsHandler;
  markUtilityBillPaid: PortalBillsHandler;
  getUtilityBillSendContextHandler: PortalBillsHandler;
  getUtilityBillReminderContextHandler: PortalBillsHandler;
  sendUtilityBillReminderHandler: PortalBillsHandler;
  deleteUtilityBill: PortalBillsHandler;
}
