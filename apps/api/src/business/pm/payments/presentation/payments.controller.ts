import { Controller, Delete, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  paymentBulkCreateSchema,
  paymentCreateSchema,
  paymentListQuerySchema,
  paymentRefundWaafiSchema,
  paymentSendReceiptSchema,
} from "@/validation/admin/financial/FinancialValidation";
import { PAYMENT_HANDLERS, type PaymentHandlers } from "../application/payments";
import {
  PAYMENT_BY_ID_ROUTES,
  PAYMENT_CANCEL_ROUTES,
  PAYMENT_RECEIPT_CONTEXT_ROUTES,
  PAYMENT_REFUND_WAAFI_ROUTES,
  PAYMENT_SEND_RECEIPT_ROUTES,
  PAYMENTS_BULK_ROUTES,
  PAYMENTS_ROUTES,
  TENANT_PAYMENT_CONTEXT_ROUTES,
} from "./payments.routes";

/**
 * TENANT PAYMENTS ON NESTJS: every /payments route of Financial.Routes.ts on both mounts. Each route answers through the
 * handler its Express router called (../application/payments.ts says why they are the same functions), in that router's order.
 */
@Controller()
export class PaymentsController {
  constructor(@Inject(PAYMENT_HANDLERS) private readonly handlers: PaymentHandlers) {}

  /** GET /payments (listPayments). */
  @Input({ query: paymentListQuerySchema })
  @Get([PAYMENTS_ROUTES.admin, PAYMENTS_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPayments(req as never, res as never);
  }

  /** POST /payments/bulk (createBulkPayments). */
  @Input({ body: paymentBulkCreateSchema })
  @Post([PAYMENTS_BULK_ROUTES.admin, PAYMENTS_BULK_ROUTES.manager])
  createMany(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createBulkPayments(req as never, res as never);
  }

  /** POST /payments (createPayment). */
  @Input({ body: paymentCreateSchema })
  @Post([PAYMENTS_ROUTES.admin, PAYMENTS_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createPayment(req as never, res as never);
  }

  /** GET /payments/:paymentId (getPaymentById). */
  @Get([PAYMENT_BY_ID_ROUTES.admin, PAYMENT_BY_ID_ROUTES.manager])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPaymentById(req as never, res as never);
  }

  /** POST /payments/:paymentId/cancel (cancelPayment). */
  @Post([PAYMENT_CANCEL_ROUTES.admin, PAYMENT_CANCEL_ROUTES.manager])
  cancel(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.cancelPayment(req as never, res as never);
  }

  /** DELETE /payments/:paymentId: the same cancellation (cancelPayment). */
  @Delete([PAYMENT_BY_ID_ROUTES.admin, PAYMENT_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.cancelPayment(req as never, res as never);
  }

  /** GET /payments/:paymentId/receipt-context (getPaymentReceiptContextHandler). */
  @Get([PAYMENT_RECEIPT_CONTEXT_ROUTES.admin, PAYMENT_RECEIPT_CONTEXT_ROUTES.manager])
  receiptContext(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPaymentReceiptContextHandler(req as never, res as never);
  }

  /** POST /payments/:paymentId/send-receipt (sendPaymentReceiptHandler). */
  @Input({ body: paymentSendReceiptSchema })
  @Post([PAYMENT_SEND_RECEIPT_ROUTES.admin, PAYMENT_SEND_RECEIPT_ROUTES.manager])
  sendReceipt(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.sendPaymentReceiptHandler(req as never, res as never);
  }

  /** POST /payments/:paymentId/refund-waafi (refundWaafiPayment). */
  @Input({ body: paymentRefundWaafiSchema })
  @Post([PAYMENT_REFUND_WAAFI_ROUTES.admin, PAYMENT_REFUND_WAAFI_ROUTES.manager])
  refundWaafi(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.refundWaafiPayment(req as never, res as never);
  }

  /** GET /tenants/:tenantId/payment-context: what the payment form opens with (getTenantPaymentContext). */
  @Get([TENANT_PAYMENT_CONTEXT_ROUTES.admin, TENANT_PAYMENT_CONTEXT_ROUTES.manager])
  tenantContext(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenantPaymentContext(req as never, res as never);
  }
}
