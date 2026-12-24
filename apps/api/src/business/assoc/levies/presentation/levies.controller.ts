import { Controller, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { LEVIES_HANDLERS, type LeviesHandlers } from "../application/levies";
import * as R from "./levies.routes";

/**
 * THE BUDGETS, LEVY RUNS, LEVY PAYMENTS AND ARREARS OF AN ASSOCIATION (ADR-060). Every route Levy.Routes.ts and LevyPayment.Routes.ts served, in their order.
 * @HttpCode(200) stands where the handler sets no status of its own: NestJS would answer a POST 201. No route names
 * its schema for the API docs: the schemas stand in the handlers' own files, which reach the database.
 */
@Controller()
export class LeviesController {
  constructor(@Inject(LEVIES_HANDLERS) private readonly handlers: LeviesHandlers) {}

  /** POST /admin/assoc/associations/:associationId/budgets. */
  @Post(R.ASSOC_BUDGETS_ROUTE)
  postBudget(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postBudget(req as never, res as never);
  }

  /** GET /admin/assoc/associations/:associationId/budgets. */
  @Get(R.ASSOC_BUDGETS_ROUTE)
  getBudgets(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBudgets(req as never, res as never);
  }

  /** POST /admin/assoc/associations/:associationId/budgets/:budgetId/cancel. */
  @Post(R.ASSOC_BUDGET_CANCEL_ROUTE)
  postBudgetCancellation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postBudgetCancellation(req as never, res as never);
  }

  /** POST /admin/assoc/associations/:associationId/levy-runs. */
  @Post(R.ASSOC_LEVY_RUNS_ROUTE)
  postLevyRun(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postLevyRun(req as never, res as never);
  }

  /** GET /admin/assoc/associations/:associationId/levies. */
  @Get(R.ASSOC_LEVIES_ROUTE)
  getLevies(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getLevies(req as never, res as never);
  }

  /** POST /admin/assoc/associations/:associationId/levy-exclusions. */
  @Post(R.ASSOC_LEVY_EXCLUSIONS_ROUTE)
  postLevyExclusion(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postLevyExclusion(req as never, res as never);
  }

  /** GET /admin/assoc/associations/:associationId/levy-exclusions. */
  @Get(R.ASSOC_LEVY_EXCLUSIONS_ROUTE)
  getLevyExclusions(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getLevyExclusions(req as never, res as never);
  }

  /** GET /admin/assoc/associations/:associationId/levies/:levyId/notice. */
  @Get(R.ASSOC_LEVY_NOTICE_ROUTE)
  getLevyNoticeHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getLevyNoticeHandler(req as never, res as never);
  }

  /** GET /admin/associations/:associationId/levy-payments. */
  @Get(R.ASSOC_LEVY_PAYMENTS_ROUTE)
  listAssociationLevyPayments(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listAssociationLevyPayments(req as never, res as never);
  }

  /** POST /admin/associations/:associationId/levy-payments. */
  @Post(R.ASSOC_LEVY_PAYMENTS_ROUTE)
  createLevyPayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createLevyPayment(req as never, res as never);
  }

  /** POST /admin/associations/:associationId/levy-payments/:levyPaymentId/correct. */
  @Post(R.ASSOC_LEVY_PAYMENT_CORRECT_ROUTE)
  @HttpCode(200)
  correctLevyPayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.correctLevyPayment(req as never, res as never);
  }

  /** GET /admin/associations/:associationId/levy-payments/:levyPaymentId/receipt. */
  @Get(R.ASSOC_LEVY_PAYMENT_RECEIPT_ROUTE)
  getLevyPaymentReceipt(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getLevyPaymentReceipt(req as never, res as never);
  }

  /** GET /admin/associations/:associationId/arrears. */
  @Get(R.ASSOC_ARREARS_ROUTE)
  getAssociationArrears(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAssociationArrears(req as never, res as never);
  }

  /** POST /admin/associations/:associationId/arrears/send-reminders. */
  @Post(R.ASSOC_ARREARS_REMINDERS_ROUTE)
  @HttpCode(200)
  sendAssociationArrearsReminders(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.sendAssociationArrearsReminders(req as never, res as never);
  }
}
