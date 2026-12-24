import { Controller, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { LEASE_TERMS_HANDLERS, type LeaseTermsHandlers } from "../application/lease-terms";
import { LEASE_TERMS_ROUTE } from "./lease-terms.routes";

/** A COMPANY'S LEASE TERMS ON NESTJS (ADR-060): both routes of lease-terms.Routes.ts, which is deleted. */
@Controller()
export class LeaseTermsController {
  constructor(@Inject(LEASE_TERMS_HANDLERS) private readonly handlers: LeaseTermsHandlers) {}

  /** GET /settings/lease-terms (getLeaseTermsSettings). */
  @Get(LEASE_TERMS_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getLeaseTermsSettings(req as never, res as never);
  }

  /** PUT /settings/lease-terms (updateLeaseTermsSettings). */
  @Put(LEASE_TERMS_ROUTE)
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateLeaseTermsSettings(req as never, res as never);
  }
}
