import { Controller, Delete, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  meterReportQuerySchema,
  utilityChargeBulkCreateSchema,
  utilityChargeCreateSchema,
  utilityChargeInvoicePendingSchema,
  utilityChargeListQuerySchema,
} from "@/validation/admin/financial/FinancialValidation";
import { UTILITY_CHARGE_HANDLERS, type UtilityChargeHandlers } from "../application/utility-charges";
import {
  UTILITY_CHARGES_ROUTES,
  UTILITY_CHARGE_BULK_ROUTES,
  UTILITY_CHARGE_BY_ID_ROUTES,
  UTILITY_CHARGE_INVOICE_PENDING_ROUTES,
  UTILITY_CHARGE_REPORT_ROUTES,
  UTILITY_CHARGE_UNITS_ROUTES,
} from "./utility-charges.routes";

/**
 * UTILITY CHARGES ON NESTJS (ADR-060): every /utility-charges route of Financial.Routes.ts on both mounts. Each route answers
 * through the handler its Express router called (../application/utility-charges.ts), in that router's order: the fixed paths
 * before /:chargeId.
 */
@Controller()
export class UtilityChargesController {
  constructor(@Inject(UTILITY_CHARGE_HANDLERS) private readonly handlers: UtilityChargeHandlers) {}

  /** GET /utility-charges/units (listUtilityChargeUnits). */
  @Get([UTILITY_CHARGE_UNITS_ROUTES.admin, UTILITY_CHARGE_UNITS_ROUTES.manager])
  units(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listUtilityChargeUnits(req as never, res as never);
  }

  /** GET /utility-charges/report (getMeterReport). */
  @Input({ query: meterReportQuerySchema })
  @Get([UTILITY_CHARGE_REPORT_ROUTES.admin, UTILITY_CHARGE_REPORT_ROUTES.manager])
  report(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getMeterReport(req as never, res as never);
  }

  /** GET /utility-charges (listUtilityCharges). */
  @Input({ query: utilityChargeListQuerySchema })
  @Get([UTILITY_CHARGES_ROUTES.admin, UTILITY_CHARGES_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listUtilityCharges(req as never, res as never);
  }

  /** POST /utility-charges/bulk (createUtilityChargesBulk). */
  @Input({ body: utilityChargeBulkCreateSchema })
  @Post([UTILITY_CHARGE_BULK_ROUTES.admin, UTILITY_CHARGE_BULK_ROUTES.manager])
  createMany(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createUtilityChargesBulk(req as never, res as never);
  }

  /** POST /utility-charges/invoice-pending (invoicePendingCharges). */
  @Input({ body: utilityChargeInvoicePendingSchema })
  @Post([UTILITY_CHARGE_INVOICE_PENDING_ROUTES.admin, UTILITY_CHARGE_INVOICE_PENDING_ROUTES.manager])
  invoicePending(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.invoicePendingCharges(req as never, res as never);
  }

  /** POST /utility-charges (createUtilityCharge). */
  @Input({ body: utilityChargeCreateSchema })
  @Post([UTILITY_CHARGES_ROUTES.admin, UTILITY_CHARGES_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createUtilityCharge(req as never, res as never);
  }

  /** DELETE /utility-charges/:chargeId (deleteUtilityCharge). */
  @Delete([UTILITY_CHARGE_BY_ID_ROUTES.admin, UTILITY_CHARGE_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteUtilityCharge(req as never, res as never);
  }
}
