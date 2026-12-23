import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  ownerInvoiceCancelSchema,
  ownerInvoiceCreateSchema,
  ownerInvoiceDraftQuerySchema,
  ownerInvoiceGenerateSchema,
  ownerInvoiceListQuerySchema,
  ownerInvoiceMonthQuerySchema,
  ownerInvoicePaymentCreateSchema,
  ownerInvoiceSendSchema,
} from "@/validation/admin/financial/OwnerInvoiceValidation";
import { OWNER_INVOICE_HANDLERS, type OwnerInvoiceHandlers } from "../application/owner-invoices";
import {
  OWNER_INVOICES_ROUTES,
  OWNER_INVOICE_BY_ID_ROUTES,
  OWNER_INVOICE_CANCEL_ROUTES,
  OWNER_INVOICE_DRAFT_ROUTES,
  OWNER_INVOICE_GENERATE_PREVIEW_ROUTES,
  OWNER_INVOICE_GENERATE_ROUTES,
  OWNER_INVOICE_KPIS_ROUTES,
  OWNER_INVOICE_MESSAGE_CONTEXT_ROUTES,
  OWNER_INVOICE_PAYMENTS_ROUTES,
  OWNER_INVOICE_SEND_ROUTES,
} from "./owner-invoices.routes";

/**
 * OWNER INVOICES ON NESTJS (ADR-060): every /owner-invoices route of Financial.Routes.ts on both mounts. Each route answers
 * through the handler its Express router called (../application/owner-invoices.ts), in that router's order: the fixed paths
 * before /:ownerInvoiceId.
 */
@Controller()
export class OwnerInvoicesController {
  constructor(@Inject(OWNER_INVOICE_HANDLERS) private readonly handlers: OwnerInvoiceHandlers) {}

  /** GET /owner-invoices/kpis (getOwnerInvoiceKpis). */
  @Input({ query: ownerInvoiceListQuerySchema })
  @Get([OWNER_INVOICE_KPIS_ROUTES.admin, OWNER_INVOICE_KPIS_ROUTES.manager])
  kpis(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerInvoiceKpis(req as never, res as never);
  }

  /** GET /owner-invoices/draft (getOwnerInvoiceDraft). */
  @Input({ query: ownerInvoiceDraftQuerySchema })
  @Get([OWNER_INVOICE_DRAFT_ROUTES.admin, OWNER_INVOICE_DRAFT_ROUTES.manager])
  draft(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerInvoiceDraft(req as never, res as never);
  }

  /** GET /owner-invoices/generate/preview (previewGenerateOwnerInvoices). */
  @Input({ query: ownerInvoiceMonthQuerySchema })
  @Get([OWNER_INVOICE_GENERATE_PREVIEW_ROUTES.admin, OWNER_INVOICE_GENERATE_PREVIEW_ROUTES.manager])
  generatePreview(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.previewGenerateOwnerInvoices(req as never, res as never);
  }

  /** POST /owner-invoices/generate (generateOwnerInvoicesHandler). */
  @Input({ body: ownerInvoiceGenerateSchema })
  @Post([OWNER_INVOICE_GENERATE_ROUTES.admin, OWNER_INVOICE_GENERATE_ROUTES.manager])
  generate(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.generateOwnerInvoicesHandler(req as never, res as never);
  }

  /** GET /owner-invoices (listOwnerInvoices). */
  @Input({ query: ownerInvoiceListQuerySchema })
  @Get([OWNER_INVOICES_ROUTES.admin, OWNER_INVOICES_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listOwnerInvoices(req as never, res as never);
  }

  /** POST /owner-invoices (createOwnerInvoiceHandler). */
  @Input({ body: ownerInvoiceCreateSchema })
  @Post([OWNER_INVOICES_ROUTES.admin, OWNER_INVOICES_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createOwnerInvoiceHandler(req as never, res as never);
  }

  /** GET /owner-invoices/:ownerInvoiceId (getOwnerInvoiceById). */
  @Get([OWNER_INVOICE_BY_ID_ROUTES.admin, OWNER_INVOICE_BY_ID_ROUTES.manager])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerInvoiceById(req as never, res as never);
  }

  /** POST /owner-invoices/:ownerInvoiceId/cancel (cancelOwnerInvoiceHandler). */
  @Input({ body: ownerInvoiceCancelSchema })
  @Post([OWNER_INVOICE_CANCEL_ROUTES.admin, OWNER_INVOICE_CANCEL_ROUTES.manager])
  cancel(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.cancelOwnerInvoiceHandler(req as never, res as never);
  }

  /** POST /owner-invoices/:ownerInvoiceId/payments (recordOwnerInvoicePaymentHandler). */
  @Input({ body: ownerInvoicePaymentCreateSchema })
  @Post([OWNER_INVOICE_PAYMENTS_ROUTES.admin, OWNER_INVOICE_PAYMENTS_ROUTES.manager])
  recordPayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordOwnerInvoicePaymentHandler(req as never, res as never);
  }

  /** GET /owner-invoices/:ownerInvoiceId/message-context (getOwnerInvoiceMessageContextHandler). */
  @Get([OWNER_INVOICE_MESSAGE_CONTEXT_ROUTES.admin, OWNER_INVOICE_MESSAGE_CONTEXT_ROUTES.manager])
  messageContext(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerInvoiceMessageContextHandler(req as never, res as never);
  }

  /** POST /owner-invoices/:ownerInvoiceId/send (sendOwnerInvoiceHandler). */
  @Input({ body: ownerInvoiceSendSchema })
  @Post([OWNER_INVOICE_SEND_ROUTES.admin, OWNER_INVOICE_SEND_ROUTES.manager])
  send(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.sendOwnerInvoiceHandler(req as never, res as never);
  }
}
