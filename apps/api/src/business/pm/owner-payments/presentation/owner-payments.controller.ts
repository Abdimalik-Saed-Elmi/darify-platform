import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { ownerPaymentsListQuerySchema } from "@/validation/admin/owner/OwnerFinanceValidation";
import { OWNER_PAYMENT_HANDLERS, type OwnerPaymentHandlers } from "../application/owner-payments";
import { OWNER_PAYMENTS_ROUTES } from "./owner-payments.routes";

/** THE OWNERS WITH THEIR BALANCES ON NESTJS (ADR-060): GET /financial/owner-payments on both mounts, through the handler its Express router called. */
@Controller()
export class OwnerPaymentsController {
  constructor(@Inject(OWNER_PAYMENT_HANDLERS) private readonly handlers: OwnerPaymentHandlers) {}

  /** GET /financial/owner-payments (listOwnerPayments). */
  @Input({ query: ownerPaymentsListQuerySchema })
  @Get([OWNER_PAYMENTS_ROUTES.admin, OWNER_PAYMENTS_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listOwnerPayments(req as never, res as never);
  }
}
