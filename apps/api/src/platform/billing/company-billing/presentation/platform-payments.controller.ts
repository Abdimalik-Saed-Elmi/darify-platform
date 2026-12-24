import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { paymentsListSchema } from "@/validation/global/subscription/SubscriptionValidation";
import { PLATFORM_PAYMENTS_HANDLERS, type PlatformPaymentsHandlers } from "../application/company-billing";
import { PLATFORM_PAYMENT_ROUTE, PLATFORM_PAYMENTS_EXPORT_ROUTE, PLATFORM_PAYMENTS_ROUTE } from "./company-billing.routes";

/** WHAT THE COMPANIES PAID THE PLATFORM, ON NESTJS (ADR-060): every route of paymentsRoutes.ts, which is deleted. /export is registered before /:id, as it was. */
@Controller()
export class PlatformPaymentsController {
  constructor(@Inject(PLATFORM_PAYMENTS_HANDLERS) private readonly handlers: PlatformPaymentsHandlers) {}

  /** GET /global/payments (listPayments). */
  @Input({ query: paymentsListSchema })
  @Get(PLATFORM_PAYMENTS_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPayments(req as never, res as never);
  }

  /** GET /global/payments/export (exportPaymentsCsv). */
  @Input({ query: paymentsListSchema })
  @Get(PLATFORM_PAYMENTS_EXPORT_ROUTE)
  exportCsv(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.exportPaymentsCsv(req as never, res as never);
  }

  /** GET /global/payments/:id (getPaymentById). */
  @Get(PLATFORM_PAYMENT_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPaymentById(req as never, res as never);
  }
}
