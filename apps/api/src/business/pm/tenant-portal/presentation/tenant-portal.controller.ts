import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { waafiPayInvoiceSchema } from "@/validation/waafipay/WaafiPayValidation";
import { TENANT_PORTAL_HANDLERS, type TenantPortalHandlers } from "../application/tenant-portal";
import {
  TENANT_DASHBOARD_ROUTE,
  TENANT_LEASES_ROUTE,
  TENANT_LEASE_BY_ID_ROUTE,
  TENANT_LEASE_SCHEDULES_ROUTE,
  TENANT_LEASE_PAYMENTS_ROUTE,
  TENANT_MAINTENANCE_REQUESTS_ROUTE,
  TENANT_UTILITY_BILLS_ROUTE,
  TENANT_UTILITY_BILL_BY_ID_ROUTE,
  TENANT_INVOICES_ROUTE,
  TENANT_PAYMENTS_ROUTE,
  TENANT_INVOICE_BY_ID_ROUTE,
  TENANT_INVOICE_PAY_WAAFI_ROUTE,
  TENANT_INVOICE_WAAFI_STATUS_ROUTE,
  TENANT_INVOICE_WAAFI_CANCEL_ROUTE,
} from "./tenant-portal.routes";

/** THE TENANT'S PORTAL (ADR-060), in TenantPortal.Routes.ts's order. The signed-in person is the scope: every handler starts from it. */
@Controller()
export class TenantPortalController {
  constructor(@Inject(TENANT_PORTAL_HANDLERS) private readonly handlers: TenantPortalHandlers) {}

  /** GET /tenant/dashboard. */
  @Get(TENANT_DASHBOARD_ROUTE)
  getTenantDashboard(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenantDashboard(req as never, res as never);
  }

  /** GET /tenant/leases. */
  @Get(TENANT_LEASES_ROUTE)
  listTenantLeases(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTenantLeases(req as never, res as never);
  }

  /** GET /tenant/leases/:leaseId. */
  @Get(TENANT_LEASE_BY_ID_ROUTE)
  getTenantLease(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenantLease(req as never, res as never);
  }

  /** GET /tenant/leases/:leaseId/schedules. */
  @Get(TENANT_LEASE_SCHEDULES_ROUTE)
  listTenantLeaseSchedules(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTenantLeaseSchedules(req as never, res as never);
  }

  /** GET /tenant/leases/:leaseId/payments. */
  @Get(TENANT_LEASE_PAYMENTS_ROUTE)
  listTenantLeasePayments(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTenantLeasePayments(req as never, res as never);
  }

  /** GET /tenant/maintenance-requests. */
  @Get(TENANT_MAINTENANCE_REQUESTS_ROUTE)
  listTenantMaintenanceRequests(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTenantMaintenanceRequests(req as never, res as never);
  }

  /** GET /tenant/utility-bills. */
  @Get(TENANT_UTILITY_BILLS_ROUTE)
  listTenantUtilityBills(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTenantUtilityBills(req as never, res as never);
  }

  /** GET /tenant/utility-bills/:billId. */
  @Get(TENANT_UTILITY_BILL_BY_ID_ROUTE)
  getTenantUtilityBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenantUtilityBill(req as never, res as never);
  }

  /** GET /tenant/invoices. */
  @Get(TENANT_INVOICES_ROUTE)
  listTenantInvoices(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTenantInvoices(req as never, res as never);
  }

  /** GET /tenant/payments. */
  @Get(TENANT_PAYMENTS_ROUTE)
  listTenantPayments(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTenantPayments(req as never, res as never);
  }

  /** GET /tenant/invoices/:invoiceId. */
  @Get(TENANT_INVOICE_BY_ID_ROUTE)
  getTenantInvoice(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenantInvoice(req as never, res as never);
  }

  /** POST /tenant/invoices/:invoiceId/pay-waafi. */
  @Input({ body: waafiPayInvoiceSchema })
  @Post(TENANT_INVOICE_PAY_WAAFI_ROUTE)
  payTenantInvoiceWaafi(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.payTenantInvoiceWaafi(req as never, res as never);
  }

  /** GET /tenant/invoices/:invoiceId/waafi-status/:referenceId. */
  @Get(TENANT_INVOICE_WAAFI_STATUS_ROUTE)
  getTenantWaafiPaymentStatus(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenantWaafiPaymentStatus(req as never, res as never);
  }

  /** POST /tenant/invoices/:invoiceId/waafi-cancel/:referenceId. */
  @Post(TENANT_INVOICE_WAAFI_CANCEL_ROUTE)
  cancelTenantWaafiPayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.cancelTenantWaafiPayment(req as never, res as never);
  }
}
