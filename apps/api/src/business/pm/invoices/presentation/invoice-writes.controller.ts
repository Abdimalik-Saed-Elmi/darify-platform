import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  autoGenerateInvoicesSchema,
  bulkInvoiceGenerateSchema,
  invoiceCreateSchema,
  invoiceUpdateSchema,
} from "@/validation/admin/financial/FinancialValidation";
import { waafiPayInvoiceSchema, waafiPaySettleSchema } from "@/validation/waafipay/WaafiPayValidation";
import { INVOICE_WRITE_HANDLERS, type InvoiceWriteHandlers } from "../application/invoice-writes";
import {
  INVOICE_AUTO_GENERATE_ROUTES,
  INVOICE_BULK_GENERATE_ROUTES,
  INVOICE_BY_ID_ROUTES,
  INVOICE_PAY_WAAFI_ROUTES,
  INVOICE_WAAFI_CANCEL_ROUTES,
  INVOICE_WAAFI_SETTLE_ROUTES,
  INVOICE_WAAFI_STATUS_ROUTES,
  INVOICES_ROUTES,
} from "./invoices.routes";

/**
 * THE INVOICE WRITES ON NESTJS (ADR-060): raise, edit, the two runs, and the WaafiPay routes that hang off an Invoice. Each
 * route answers through the handler its Express router called (../application/invoice-writes.ts), in that router's order.
 */
@Controller()
export class InvoiceWritesController {
  constructor(@Inject(INVOICE_WRITE_HANDLERS) private readonly handlers: InvoiceWriteHandlers) {}

  /** POST /invoices/bulk-generate (bulkInvoiceGenerate). */
  @Input({ body: bulkInvoiceGenerateSchema })
  @Post([INVOICE_BULK_GENERATE_ROUTES.admin, INVOICE_BULK_GENERATE_ROUTES.manager])
  bulkGenerate(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.bulkInvoiceGenerate(req as never, res as never);
  }

  /** POST /invoices/auto-generate (autoGenerateInvoices). */
  @Input({ body: autoGenerateInvoicesSchema })
  @Post([INVOICE_AUTO_GENERATE_ROUTES.admin, INVOICE_AUTO_GENERATE_ROUTES.manager])
  autoGenerate(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.autoGenerateInvoices(req as never, res as never);
  }

  /** POST /invoices (createInvoice). */
  @Input({ body: invoiceCreateSchema })
  @Post([INVOICES_ROUTES.admin, INVOICES_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createInvoice(req as never, res as never);
  }

  /** PUT /invoices/:invoiceId (updateInvoice). */
  @Input({ body: invoiceUpdateSchema })
  @Put([INVOICE_BY_ID_ROUTES.admin, INVOICE_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateInvoice(req as never, res as never);
  }

  /** POST /invoices/:invoiceId/pay-waafi (adminPayInvoiceWaafi). */
  @Input({ body: waafiPayInvoiceSchema })
  @Post([INVOICE_PAY_WAAFI_ROUTES.admin, INVOICE_PAY_WAAFI_ROUTES.manager])
  payWaafi(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminPayInvoiceWaafi(req as never, res as never);
  }

  /** GET /invoices/:invoiceId/waafi-status/:referenceId (adminGetWaafiPaymentStatus): the read settles an attempt WaafiPay has answered. */
  @Get([INVOICE_WAAFI_STATUS_ROUTES.admin, INVOICE_WAAFI_STATUS_ROUTES.manager])
  waafiStatus(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminGetWaafiPaymentStatus(req as never, res as never);
  }

  /** POST /invoices/:invoiceId/waafi-cancel/:referenceId (adminCancelWaafiPayment). */
  @Post([INVOICE_WAAFI_CANCEL_ROUTES.admin, INVOICE_WAAFI_CANCEL_ROUTES.manager])
  cancelWaafi(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminCancelWaafiPayment(req as never, res as never);
  }

  /** POST /invoices/:invoiceId/waafi-settle/:referenceId (adminSettleWaafiPayment): administrators only, the handler refuses a manager. */
  @Input({ body: waafiPaySettleSchema })
  @Post([INVOICE_WAAFI_SETTLE_ROUTES.admin, INVOICE_WAAFI_SETTLE_ROUTES.manager])
  settleWaafi(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.adminSettleWaafiPayment(req as never, res as never);
  }
}
