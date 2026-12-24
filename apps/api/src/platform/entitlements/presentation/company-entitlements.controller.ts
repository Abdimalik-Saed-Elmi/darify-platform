import { Controller, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { COMPANY_ENTITLEMENTS_HANDLERS, type CompanyEntitlementsHandlers } from "../application/company-entitlements";
import { COMPANY_ENTITLEMENTS_ROUTE, COMPANY_ENTITLEMENT_ROUTE } from "./company-entitlements.routes";

/** A COMPANY'S MODULE SWITCHES, WHICH PLATFORM STAFF HOLD ON NESTJS (ADR-060): both routes of entitlementRoutes.ts, which is deleted. */
@Controller()
export class CompanyEntitlementsController {
  constructor(@Inject(COMPANY_ENTITLEMENTS_HANDLERS) private readonly handlers: CompanyEntitlementsHandlers) {}

  /** GET /global/entitlements/companies/:companyId (getCompanyEntitlements). */
  @Get(COMPANY_ENTITLEMENTS_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyEntitlements(req as never, res as never);
  }

  /** PUT /global/entitlements/companies/:companyId/:capability (putCompanyEntitlement). */
  @Put(COMPANY_ENTITLEMENT_ROUTE)
  set(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putCompanyEntitlement(req as never, res as never);
  }
}
