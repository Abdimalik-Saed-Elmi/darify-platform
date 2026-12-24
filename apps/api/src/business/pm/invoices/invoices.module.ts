import { Module, type DynamicModule } from "@nestjs/common";
import { adminCancelWaafiPayment, adminGetWaafiPaymentStatus, adminPayInvoiceWaafi, adminSettleWaafiPayment, getWaafiPayAvailability } from "@/controller/admin/financial/WaafiPayInvoiceController";
import { INVOICE_REGISTER } from "./application/invoice-register";
import { INVOICE_WRITE_HANDLERS, type InvoiceWriteHandlers } from "./application/invoice-writes";
import { autoGenerateInvoices, bulkInvoiceGenerate, createInvoice, updateInvoice } from "./infrastructure/invoice-write-handlers";
import { ServiceInvoiceRegister } from "./infrastructure/service.invoice-register";
import { InvoiceWritesController } from "./presentation/invoice-writes.controller";
import { InvoicesController } from "./presentation/invoices.controller";
import { WaafiPayAvailabilityController } from "./presentation/waafipay-availability.controller";

/** The handlers of the writes, bound to the port by token. */
export const invoiceWriteHandlers: InvoiceWriteHandlers = {
  bulkInvoiceGenerate,
  autoGenerateInvoices,
  createInvoice,
  updateInvoice,
  adminPayInvoiceWaafi,
  adminGetWaafiPaymentStatus,
  adminCancelWaafiPayment,
  adminSettleWaafiPayment,
  getWaafiPayAvailability,
} as unknown as InvoiceWriteHandlers;

/**
 * PM'S INVOICES MODULE (issue #222, P3 M02): registers the routes and nothing in front of them; the guard chains are the
 * composition root's (src/routes/nest/binders/invoices.ts), as the Express router files owned them.
 */
@Module({})
export class InvoicesModule {
  static register(): DynamicModule {
    return {
      module: InvoicesModule,
      controllers: [InvoicesController, InvoiceWritesController, WaafiPayAvailabilityController],
      providers: [
        { provide: INVOICE_REGISTER, useClass: ServiceInvoiceRegister },
        { provide: INVOICE_WRITE_HANDLERS, useValue: invoiceWriteHandlers },
      ],
    };
  }
}
