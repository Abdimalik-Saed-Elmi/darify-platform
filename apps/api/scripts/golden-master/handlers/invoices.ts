import type { Handler } from "./handler";

/** Plan 02 M02: the invoice handlers the golden master calls (stage 01, the M9 probe, every invoice detail). */
export async function invoiceHandlers() {
  const ctl = await import("../../../src/controller/admin/financial/InvoiceController");
  return {
    createInvoice: ctl.createInvoice as Handler,
    getInvoiceById: ctl.getInvoiceById as Handler,
    bulkInvoiceGeneratePreview: ctl.bulkInvoiceGeneratePreview as Handler,
    bulkInvoiceGenerate: ctl.bulkInvoiceGenerate as Handler,
    autoGenerateInvoices: ctl.autoGenerateInvoices as Handler,
    listInvoices: ctl.listInvoices as Handler,
    deleteInvoice: ctl.deleteInvoice as Handler,
    cancelInvoice: ctl.cancelInvoice as Handler,
  };
}
