/**
 * OWNER INVOICES ON NESTJS: the port the controller is given.
 *
 * The handlers are OwnerInvoiceController.ts's, MOVED UNCHANGED to ../infrastructure/owner-invoice-handlers.ts: each reads
 * the request and writes the response itself, exactly as it did behind the Express router, so every check runs in the same
 * order with the same answers. The controller is given them by token and never imports infrastructure (ADR-057's layer
 * rule); the guard chains in front of each route are the composition root's (src/routes/nest/binders/owner-invoices.ts).
 *
 * The request and response are the Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no
 * package, so their types are opaque here.
 */
export const OWNER_INVOICE_HANDLERS = Symbol("OWNER_INVOICE_HANDLERS");

export type OwnerInvoiceHandler = (req: never, res: never) => Promise<unknown>;

export interface OwnerInvoiceHandlers {
  getOwnerInvoiceKpis: OwnerInvoiceHandler;
  getOwnerInvoiceDraft: OwnerInvoiceHandler;
  previewGenerateOwnerInvoices: OwnerInvoiceHandler;
  generateOwnerInvoicesHandler: OwnerInvoiceHandler;
  listOwnerInvoices: OwnerInvoiceHandler;
  createOwnerInvoiceHandler: OwnerInvoiceHandler;
  getOwnerInvoiceById: OwnerInvoiceHandler;
  cancelOwnerInvoiceHandler: OwnerInvoiceHandler;
  recordOwnerInvoicePaymentHandler: OwnerInvoiceHandler;
  getOwnerInvoiceMessageContextHandler: OwnerInvoiceHandler;
  sendOwnerInvoiceHandler: OwnerInvoiceHandler;
  listOwnerInvoicePayments: OwnerInvoiceHandler;
  getOwnerInvoicePaymentById: OwnerInvoiceHandler;
  cancelOwnerInvoicePaymentHandler: OwnerInvoiceHandler;
  getOwnerReceiptMessageContextHandler: OwnerInvoiceHandler;
  sendOwnerReceiptHandler: OwnerInvoiceHandler;
}
