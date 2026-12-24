/**
 * THE BULK BILLS OF IN-HOUSE SERVICE PROVIDERS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/utility). Each reads
 * the request and writes the response itself, so every check runs in the same order with the same answers. The controller is
 * given them by token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/utility.ts).
 */
export const BULK_BILLS_HANDLERS = Symbol("BULK_BILLS_HANDLERS");

export type BulkBillsHandler = (req: never, res: never) => Promise<unknown>;

export interface BulkBillsHandlers {
  getContext: BulkBillsHandler;
  listBills: BulkBillsHandler;
  createBill: BulkBillsHandler;
  cancelPayment: BulkBillsHandler;
  getBill: BulkBillsHandler;
  payBill: BulkBillsHandler;
  cancelBill: BulkBillsHandler;
}
