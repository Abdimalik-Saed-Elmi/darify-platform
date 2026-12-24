import { Module, type DynamicModule } from "@nestjs/common";
import { OWNER_INVOICE_HANDLERS, type OwnerInvoiceHandlers } from "./application/owner-invoices";
import {
  cancelOwnerInvoiceHandler,
  cancelOwnerInvoicePaymentHandler,
  createOwnerInvoiceHandler,
  generateOwnerInvoicesHandler,
  getOwnerInvoiceById,
  getOwnerInvoiceDraft,
  getOwnerInvoiceKpis,
  getOwnerInvoiceMessageContextHandler,
  getOwnerInvoicePaymentById,
  getOwnerReceiptMessageContextHandler,
  listOwnerInvoicePayments,
  listOwnerInvoices,
  previewGenerateOwnerInvoices,
  recordOwnerInvoicePaymentHandler,
  sendOwnerInvoiceHandler,
  sendOwnerReceiptHandler,
} from "./infrastructure/owner-invoice-handlers";
import { OwnerInvoicePaymentsController } from "./presentation/owner-invoice-payments.controller";
import { OwnerInvoicesController } from "./presentation/owner-invoices.controller";

/** The handlers, bound to the port by token. */
export const ownerInvoiceHandlers: OwnerInvoiceHandlers = {
  getOwnerInvoiceKpis,
  getOwnerInvoiceDraft,
  previewGenerateOwnerInvoices,
  generateOwnerInvoicesHandler,
  listOwnerInvoices,
  createOwnerInvoiceHandler,
  getOwnerInvoiceById,
  cancelOwnerInvoiceHandler,
  recordOwnerInvoicePaymentHandler,
  getOwnerInvoiceMessageContextHandler,
  sendOwnerInvoiceHandler,
  listOwnerInvoicePayments,
  getOwnerInvoicePaymentById,
  cancelOwnerInvoicePaymentHandler,
  getOwnerReceiptMessageContextHandler,
  sendOwnerReceiptHandler,
} as unknown as OwnerInvoiceHandlers;

/**
 * OWNER INVOICES (ADR 0004): every route of /financial/owner-invoices and /financial/owner-invoice-payments on both mounts. The module registers the routes and
 * nothing in front of them: the guard chains (each mount's, then the Property Management write gate) are the composition root's.
 */
@Module({})
export class OwnerInvoicesModule {
  static register(): DynamicModule {
    return {
      module: OwnerInvoicesModule,
      controllers: [OwnerInvoicesController, OwnerInvoicePaymentsController],
      providers: [{ provide: OWNER_INVOICE_HANDLERS, useValue: ownerInvoiceHandlers }],
    };
  }
}
