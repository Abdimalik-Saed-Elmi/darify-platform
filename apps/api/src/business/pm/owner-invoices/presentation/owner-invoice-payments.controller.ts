import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { ownerInvoiceCancelSchema, ownerInvoicePaymentListQuerySchema, ownerInvoiceSendSchema } from "@/validation/admin/financial/OwnerInvoiceValidation";
import { OWNER_INVOICE_HANDLERS, type OwnerInvoiceHandlers } from "../application/owner-invoices";
import {
  OWNER_INVOICE_PAYMENT_BY_ID_ROUTES,
  OWNER_INVOICE_PAYMENT_CANCEL_ROUTES,
  OWNER_INVOICE_PAYMENT_MESSAGE_CONTEXT_ROUTES,
  OWNER_INVOICE_PAYMENT_SEND_ROUTES,
  OWNER_INVOICE_PAYMENT_LIST_ROUTES,
} from "./owner-invoices.routes";

/**
 * THE PAYMENTS OF OWNER INVOICES ON NESTJS (ADR-060): every /owner-invoice-payments route of Financial.Routes.ts on both
 * mounts. Each route answers through the handler its Express router called (../application/owner-invoices.ts), in that
 * router's order.
 */
@Controller()
export class OwnerInvoicePaymentsController {
  constructor(@Inject(OWNER_INVOICE_HANDLERS) private readonly handlers: OwnerInvoiceHandlers) {}

  /** GET /owner-invoice-payments (listOwnerInvoicePayments). */
  @Input({ query: ownerInvoicePaymentListQuerySchema })
  @Get([OWNER_INVOICE_PAYMENT_LIST_ROUTES.admin, OWNER_INVOICE_PAYMENT_LIST_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listOwnerInvoicePayments(req as never, res as never);
  }

  /** GET /owner-invoice-payments/:paymentId (getOwnerInvoicePaymentById). */
  @Get([OWNER_INVOICE_PAYMENT_BY_ID_ROUTES.admin, OWNER_INVOICE_PAYMENT_BY_ID_ROUTES.manager])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerInvoicePaymentById(req as never, res as never);
  }

  /** POST /owner-invoice-payments/:paymentId/cancel (cancelOwnerInvoicePaymentHandler). */
  @Input({ body: ownerInvoiceCancelSchema })
  @Post([OWNER_INVOICE_PAYMENT_CANCEL_ROUTES.admin, OWNER_INVOICE_PAYMENT_CANCEL_ROUTES.manager])
  cancel(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.cancelOwnerInvoicePaymentHandler(req as never, res as never);
  }

  /** GET /owner-invoice-payments/:paymentId/message-context (getOwnerReceiptMessageContextHandler). */
  @Get([OWNER_INVOICE_PAYMENT_MESSAGE_CONTEXT_ROUTES.admin, OWNER_INVOICE_PAYMENT_MESSAGE_CONTEXT_ROUTES.manager])
  messageContext(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerReceiptMessageContextHandler(req as never, res as never);
  }

  /** POST /owner-invoice-payments/:paymentId/send (sendOwnerReceiptHandler). */
  @Input({ body: ownerInvoiceSendSchema })
  @Post([OWNER_INVOICE_PAYMENT_SEND_ROUTES.admin, OWNER_INVOICE_PAYMENT_SEND_ROUTES.manager])
  send(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.sendOwnerReceiptHandler(req as never, res as never);
  }
}
