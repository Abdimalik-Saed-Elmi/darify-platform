import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { maintenanceCompanyListQuerySchema } from "@/validation/admin/building/BuildingValidation";
import { OWNER_PORTAL_HANDLERS, type OwnerPortalHandlers } from "../application/owner-portal";
import {
  OWNER_DASHBOARD_ROUTE,
  OWNER_FINANCIALS_ROUTE,
  OWNER_UNITS_ROUTE,
  OWNER_UNIT_BY_ID_ROUTE,
  OWNER_MAINTENANCE_REQUESTS_ROUTE,
  OWNER_MAINTENANCE_REQUEST_BY_ID_ROUTE,
  MY_OWNER_INVOICES_ROUTE,
  MY_OWNER_INVOICE_BY_ID_ROUTE,
  MY_OWNER_INVOICE_PAYMENTS_ROUTE,
  MY_OWNER_INVOICE_PAYMENT_BY_ID_ROUTE,
  OWNER_PDF_CONTEXT_ROUTE,
} from "./owner-portal.routes";

/** THE OWNER'S PORTAL (ADR-060), in PropertyOwner.Routes.ts's order. The signed-in person is the scope: every handler starts from it. */
@Controller()
export class OwnerPortalController {
  constructor(@Inject(OWNER_PORTAL_HANDLERS) private readonly handlers: OwnerPortalHandlers) {}

  /** GET /property-owner/dashboard. */
  @Get(OWNER_DASHBOARD_ROUTE)
  getPropertyOwnerDashboard(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPropertyOwnerDashboard(req as never, res as never);
  }

  /** GET /property-owner/financials. */
  @Get(OWNER_FINANCIALS_ROUTE)
  getPropertyOwnerFinancialsOverview(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPropertyOwnerFinancialsOverview(req as never, res as never);
  }

  /** GET /property-owner/units. */
  @Get(OWNER_UNITS_ROUTE)
  listPropertyOwnerUnits(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPropertyOwnerUnits(req as never, res as never);
  }

  /** GET /property-owner/units/:unitId. */
  @Get(OWNER_UNIT_BY_ID_ROUTE)
  getPropertyOwnerUnitById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPropertyOwnerUnitById(req as never, res as never);
  }

  /** GET /property-owner/maintenance-requests. */
  @Input({ query: maintenanceCompanyListQuerySchema })
  @Get(OWNER_MAINTENANCE_REQUESTS_ROUTE)
  listPropertyOwnerMaintenanceRequests(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPropertyOwnerMaintenanceRequests(req as never, res as never);
  }

  /** GET /property-owner/maintenance-requests/:maintenanceId. */
  @Get(OWNER_MAINTENANCE_REQUEST_BY_ID_ROUTE)
  getPropertyOwnerMaintenanceById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPropertyOwnerMaintenanceById(req as never, res as never);
  }

  /** GET /property-owner/owner-invoices. */
  @Get(MY_OWNER_INVOICES_ROUTE)
  listMyOwnerInvoices(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listMyOwnerInvoices(req as never, res as never);
  }

  /** GET /property-owner/owner-invoices/:ownerInvoiceId. */
  @Get(MY_OWNER_INVOICE_BY_ID_ROUTE)
  getMyOwnerInvoice(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getMyOwnerInvoice(req as never, res as never);
  }

  /** GET /property-owner/owner-invoice-payments. */
  @Get(MY_OWNER_INVOICE_PAYMENTS_ROUTE)
  listMyOwnerInvoicePayments(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listMyOwnerInvoicePayments(req as never, res as never);
  }

  /** GET /property-owner/owner-invoice-payments/:paymentId. */
  @Get(MY_OWNER_INVOICE_PAYMENT_BY_ID_ROUTE)
  getMyOwnerInvoicePayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getMyOwnerInvoicePayment(req as never, res as never);
  }

  /** GET /property-owner/pdf-context. */
  @Get(OWNER_PDF_CONTEXT_ROUTE)
  getOwnerPortalPdfContext(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerPortalPdfContext(req as never, res as never);
  }
}
