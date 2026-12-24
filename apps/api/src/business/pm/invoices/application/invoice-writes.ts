/**
 * THE INVOICE WRITES ON NESTJS, the status of a WaafiPay payment and whether WaafiPay is set up: the port their controllers are given.
 *
 * The handlers are InvoiceController.ts's, MOVED UNCHANGED to ../infrastructure/invoice-write-handlers.ts, and the five
 * WaafiPay handlers of WaafiPayInvoiceController.ts, which stays where it is. Each reads the request and writes the response itself, exactly as it did behind the Express router. The controller is given them by token and never imports
 * infrastructure (ADR-057's layer rule); the guard chains are the composition root's (src/routes/nest/binders/invoices.ts).
 *
 * The request and response are the Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no
 * package, so their types are opaque here.
 */
export const INVOICE_WRITE_HANDLERS = Symbol("INVOICE_WRITE_HANDLERS");

export type InvoiceWriteHandler = (req: never, res: never) => Promise<unknown>;

export interface InvoiceWriteHandlers {
  bulkInvoiceGenerate: InvoiceWriteHandler;
  autoGenerateInvoices: InvoiceWriteHandler;
  createInvoice: InvoiceWriteHandler;
  updateInvoice: InvoiceWriteHandler;
  adminPayInvoiceWaafi: InvoiceWriteHandler;
  adminGetWaafiPaymentStatus: InvoiceWriteHandler;
  adminCancelWaafiPayment: InvoiceWriteHandler;
  adminSettleWaafiPayment: InvoiceWriteHandler;
  getWaafiPayAvailability: InvoiceWriteHandler;
}
