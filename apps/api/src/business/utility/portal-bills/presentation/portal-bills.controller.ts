import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  unitPendingStatementSendSchema,
  utilityBillBulkCreateSchema,
  utilityBillCreateSchema,
  utilityBillMarkPaidSchema,
  utilityBillSendReminderSchema,
  utilityBillSendSchema,
  utilityBillUpdateSchema,
} from "@/validation/utility/UtilityValidation";
import { PORTAL_BILLS_HANDLERS, type PortalBillsHandlers } from "../application/portal-bills";
import * as R from "./portal-bills.routes";

/** THE SERVICE PROVIDER PORTAL'S UNITS AND BILLS (ADR-060): every route src/routes/utility/index.ts served, in its order. */
@Controller()
export class PortalBillsController {
  constructor(@Inject(PORTAL_BILLS_HANDLERS) private readonly handlers: PortalBillsHandlers) {}

  /** GET /utility/property/buildings. */
  @Get(R.PORTAL_BUILDINGS_ROUTE)
  listPropertyBuildings(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPropertyBuildings(req as never, res as never);
  }

  /** GET /utility/occupied-units. */
  @Get(R.PORTAL_OCCUPIED_UNITS_ROUTE)
  listOccupiedUnitsForBilling(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listOccupiedUnitsForBilling(req as never, res as never);
  }

  /** GET /utility/units/:unitId/pending-bills. */
  @Get(R.PORTAL_UNIT_PENDING_BILLS_ROUTE)
  getUnitPendingBills(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUnitPendingBills(req as never, res as never);
  }

  /** GET /utility/units/:unitId/statement-reminder-context. */
  @Get(R.PORTAL_UNIT_STATEMENT_CONTEXT_ROUTE)
  getUnitStatementReminderContextHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUnitStatementReminderContextHandler(req as never, res as never);
  }

  /** POST /utility/units/:unitId/send-pending-statement. */
  @Input({ body: unitPendingStatementSendSchema })
  @Post(R.PORTAL_UNIT_STATEMENT_SEND_ROUTE)
  sendUnitPendingStatementHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.sendUnitPendingStatementHandler(req as never, res as never);
  }

  /** GET /utility/units/:unitId/billing-context. */
  @Get(R.PORTAL_UNIT_BILLING_CONTEXT_ROUTE)
  getUnitBillingContext(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUnitBillingContext(req as never, res as never);
  }

  /** GET /utility/bills. */
  @Get(R.PORTAL_BILLS_ROUTE)
  listUtilityBills(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listUtilityBills(req as never, res as never);
  }

  /** POST /utility/bills/bulk. */
  @Input({ body: utilityBillBulkCreateSchema })
  @Post(R.PORTAL_BILLS_BULK_ROUTE)
  createBulkUtilityBills(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createBulkUtilityBills(req as never, res as never);
  }

  /** POST /utility/bills. */
  @Input({ body: utilityBillCreateSchema })
  @Post(R.PORTAL_BILLS_ROUTE)
  createUtilityBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createUtilityBill(req as never, res as never);
  }

  /** GET /utility/bills/:billId. */
  @Get(R.PORTAL_BILL_ROUTE)
  getUtilityBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUtilityBill(req as never, res as never);
  }

  /** PUT /utility/bills/:billId. */
  @Input({ body: utilityBillUpdateSchema })
  @Put(R.PORTAL_BILL_ROUTE)
  updateUtilityBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateUtilityBill(req as never, res as never);
  }

  /** POST /utility/bills/:billId/send. */
  @Input({ body: utilityBillSendSchema })
  @Post(R.PORTAL_BILL_SEND_ROUTE)
  sendUtilityBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.sendUtilityBill(req as never, res as never);
  }

  /** POST /utility/bills/:billId/mark-paid. */
  @Input({ body: utilityBillMarkPaidSchema })
  @Post(R.PORTAL_BILL_MARK_PAID_ROUTE)
  markUtilityBillPaid(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.markUtilityBillPaid(req as never, res as never);
  }

  /** GET /utility/bills/:billId/send-context. */
  @Get(R.PORTAL_BILL_SEND_CONTEXT_ROUTE)
  getUtilityBillSendContextHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUtilityBillSendContextHandler(req as never, res as never);
  }

  /** GET /utility/bills/:billId/reminder-context. */
  @Get(R.PORTAL_BILL_REMINDER_CONTEXT_ROUTE)
  getUtilityBillReminderContextHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUtilityBillReminderContextHandler(req as never, res as never);
  }

  /** POST /utility/bills/:billId/send-reminder. */
  @Input({ body: utilityBillSendReminderSchema })
  @Post(R.PORTAL_BILL_REMINDER_SEND_ROUTE)
  sendUtilityBillReminderHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.sendUtilityBillReminderHandler(req as never, res as never);
  }

  /** DELETE /utility/bills/:billId. */
  @Delete(R.PORTAL_BILL_ROUTE)
  deleteUtilityBill(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteUtilityBill(req as never, res as never);
  }
}
