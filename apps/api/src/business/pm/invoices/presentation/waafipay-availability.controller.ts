import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { INVOICE_WRITE_HANDLERS, type InvoiceWriteHandlers } from "../application/invoice-writes";
import { WAAFIPAY_AVAILABILITY_ROUTES } from "./invoices.routes";

/** WHETHER THE COMPANY CAN BE PAID BY WAAFIPAY (ADR-060): GET /financial/waafipay/availability on both mounts, through the handler its Express router called. */
@Controller()
export class WaafiPayAvailabilityController {
  constructor(@Inject(INVOICE_WRITE_HANDLERS) private readonly handlers: InvoiceWriteHandlers) {}

  /** GET /financial/waafipay/availability (getWaafiPayAvailability). */
  @Get([WAAFIPAY_AVAILABILITY_ROUTES.admin, WAAFIPAY_AVAILABILITY_ROUTES.manager])
  availability(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getWaafiPayAvailability(req as never, res as never);
  }
}
