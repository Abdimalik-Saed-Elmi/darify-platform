import type { Handler } from "./handler";

/** Plan 02 M07: owner invoices - draft, preview, generate, manual, detail, and a payment's cancel. */
export async function ownerInvoiceHandlers() {
  const ctl = await import("../../../src/business/pm/owner-invoices/infrastructure/owner-invoice-handlers");
  return {
    getOwnerInvoiceDraft: ctl.getOwnerInvoiceDraft as Handler,
    previewGenerateOwnerInvoices: ctl.previewGenerateOwnerInvoices as Handler,
    generateOwnerInvoicesHandler: ctl.generateOwnerInvoicesHandler as Handler,
    createOwnerInvoiceHandler: ctl.createOwnerInvoiceHandler as Handler,
    getOwnerInvoiceById: ctl.getOwnerInvoiceById as Handler,
    getOwnerInvoicePaymentById: ctl.getOwnerInvoicePaymentById as Handler,
    cancelOwnerInvoicePaymentHandler: ctl.cancelOwnerInvoicePaymentHandler as Handler,
  };
}
