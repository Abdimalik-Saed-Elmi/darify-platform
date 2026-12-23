import type { Handler } from "./handler";

/** Plan 02 M02: the invoice handlers the golden master calls (stage 01, the M9 probe, every invoice detail, step I1). */
export async function invoiceHandlers() {
  const ctl = await import("../../../src/business/pm/invoices/infrastructure/invoice-write-handlers");
  const nest = await import("../invoice-screens");
  return {
    createInvoice: ctl.createInvoice as Handler,
    updateInvoice: ctl.updateInvoice as Handler,
    getInvoiceById: nest.getInvoiceById as Handler,
    bulkInvoiceGeneratePreview: nest.bulkInvoiceGeneratePreview as Handler,
    bulkInvoiceGenerate: ctl.bulkInvoiceGenerate as Handler,
    autoGenerateInvoices: ctl.autoGenerateInvoices as Handler,
    listInvoices: nest.listInvoices as Handler,
    deleteInvoice: nest.deleteInvoice as Handler,
    cancelInvoice: nest.cancelInvoice as Handler,
  };
}
