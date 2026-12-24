import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { BULK_BILLS_HANDLERS, type BulkBillsHandlers } from "../application/bulk-bills";
import * as R from "./bulk-bills.routes";

/** THE BULK BILLS OF IN-HOUSE SERVICE PROVIDERS (ADR-060): every route src/routes/admin/utility/BulkUtilityBill.Routes.ts served, in its order. */
@Controller()
export class BulkBillsController {
  constructor(@Inject(BULK_BILLS_HANDLERS) private readonly handlers: BulkBillsHandlers) {}

  /** GET /admin/bulk-utility-bills/context. */
  @Get(R.BULK_BILLS_CONTEXT_ROUTE)
  getContext(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getContext(req as never, res as never);
  }

  /** GET /admin/bulk-utility-bills. */
  @Get(R.BULK_BILLS_ROUTE)
  listBills(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listBills(req as never, res as never);
  }

  /** POST /admin/bulk-utility-bills. */
  @Post(R.BULK_BILLS_ROUTE)
  createBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createBill(req as never, res as never);
  }

  /** POST /admin/bulk-utility-bills/payments/:paymentId/cancel. */
  @Post(R.BULK_BILL_PAYMENT_CANCEL_ROUTE)
  cancelPayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.cancelPayment(req as never, res as never);
  }

  /** GET /admin/bulk-utility-bills/:billId. */
  @Get(R.BULK_BILL_ROUTE)
  getBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBill(req as never, res as never);
  }

  /** POST /admin/bulk-utility-bills/:billId/payments. */
  @Post(R.BULK_BILL_PAYMENTS_ROUTE)
  payBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.payBill(req as never, res as never);
  }

  /** POST /admin/bulk-utility-bills/:billId/cancel. */
  @Post(R.BULK_BILL_CANCEL_ROUTE)
  cancelBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.cancelBill(req as never, res as never);
  }
}
