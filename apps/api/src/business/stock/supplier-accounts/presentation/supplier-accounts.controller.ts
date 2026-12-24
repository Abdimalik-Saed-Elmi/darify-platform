import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { SUPPLIER_ACCOUNT_HANDLERS, type SupplierAccountHandlers } from "../application/supplier-accounts";
import {
  SUPPLIER_ACCOUNT_BILLS_ROUTE,
  SUPPLIER_ACCOUNT_BY_ID_ROUTE,
  SUPPLIER_ACCOUNT_PAYOUTS_ROUTE,
  SUPPLIER_ACCOUNTS_ROUTE,
  SUPPLIER_BILL_CANCEL_ROUTE,
  SUPPLIER_BILL_PAYMENTS_ROUTE,
  SUPPLIER_PAYMENT_CANCEL_ROUTE,
} from "./supplier-accounts.routes";

/**
 * SUPPLIER ACCOUNTS ON NESTJS (ADR-060): every route of SupplierAccount.Routes.ts, which is deleted - what is owed to each
 * Supplier, its bills, payments and payouts. The order below is the router's own.
 */
@Controller()
export class SupplierAccountsController {
  constructor(@Inject(SUPPLIER_ACCOUNT_HANDLERS) private readonly handlers: SupplierAccountHandlers) {}

  /** GET /supplier-accounts (getSupplierAccounts). */
  @Get(SUPPLIER_ACCOUNTS_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSupplierAccounts(req as never, res as never);
  }

  /** POST /supplier-accounts/bills/:billId/payments (postSupplierPayment). */
  @Post(SUPPLIER_BILL_PAYMENTS_ROUTE)
  payBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postSupplierPayment(req as never, res as never);
  }

  /** POST /supplier-accounts/bills/:billId/cancel (postCancelSupplierBill). */
  @Post(SUPPLIER_BILL_CANCEL_ROUTE)
  cancelBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postCancelSupplierBill(req as never, res as never);
  }

  /** POST /supplier-accounts/payments/:paymentId/cancel (postCancelSupplierPayment). */
  @Post(SUPPLIER_PAYMENT_CANCEL_ROUTE)
  cancelPayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postCancelSupplierPayment(req as never, res as never);
  }

  /** GET /supplier-accounts/:supplierId (getSupplierAccount). */
  @Get(SUPPLIER_ACCOUNT_BY_ID_ROUTE)
  byId(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSupplierAccount(req as never, res as never);
  }

  /** POST /supplier-accounts/:supplierId/bills (postSupplierBill). */
  @Post(SUPPLIER_ACCOUNT_BILLS_ROUTE)
  addBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postSupplierBill(req as never, res as never);
  }

  /** POST /supplier-accounts/:supplierId/payouts (postSupplierPayout). */
  @Post(SUPPLIER_ACCOUNT_PAYOUTS_ROUTE)
  payOut(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postSupplierPayout(req as never, res as never);
  }
}
