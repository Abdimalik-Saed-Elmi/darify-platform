import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { EXPENSE_HANDLERS, type ExpenseHandlers } from "../application/expenses";
import {
  EXPENSE_BY_ID_ROUTES,
  EXPENSE_CANCEL_ROUTES,
  EXPENSE_CATEGORIES_ROUTES,
  EXPENSE_CATEGORY_BY_ID_ROUTES,
  EXPENSE_PERMANENT_ROUTES,
  EXPENSE_SUMMARY_ROUTES,
  EXPENSES_ROUTES,
} from "./expenses.routes";

/**
 * PM'S EXPENSES ON NESTJS (ADR-060): every route of Expense.Routes.ts, on both mounts, through the handler that router
 * called (../application/expenses.ts). The order is the router's own: the category and summary paths stand before
 * /:expenseId, which would otherwise answer them. The handlers check their bodies by hand, so no route names a schema.
 */
@Controller()
export class ExpensesController {
  constructor(@Inject(EXPENSE_HANDLERS) private readonly handlers: ExpenseHandlers) {}

  /** GET /expenses/categories (getExpenseCategories). It first links any old category to its Ledger Account. */
  @Get([EXPENSE_CATEGORIES_ROUTES.admin, EXPENSE_CATEGORIES_ROUTES.manager])
  categories(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getExpenseCategories(req as never, res as never);
  }

  /** POST /expenses/categories (createExpenseCategory). */
  @Post([EXPENSE_CATEGORIES_ROUTES.admin, EXPENSE_CATEGORIES_ROUTES.manager])
  createCategory(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createExpenseCategory(req as never, res as never);
  }

  /** GET /expenses/categories/:categoryId (getExpenseCategoryById). */
  @Get([EXPENSE_CATEGORY_BY_ID_ROUTES.admin, EXPENSE_CATEGORY_BY_ID_ROUTES.manager])
  category(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getExpenseCategoryById(req as never, res as never);
  }

  /** PUT /expenses/categories/:categoryId (updateExpenseCategory). */
  @Put([EXPENSE_CATEGORY_BY_ID_ROUTES.admin, EXPENSE_CATEGORY_BY_ID_ROUTES.manager])
  updateCategory(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateExpenseCategory(req as never, res as never);
  }

  /** DELETE /expenses/categories/:categoryId (deleteExpenseCategory). */
  @Delete([EXPENSE_CATEGORY_BY_ID_ROUTES.admin, EXPENSE_CATEGORY_BY_ID_ROUTES.manager])
  deleteCategory(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteExpenseCategory(req as never, res as never);
  }

  /** GET /expenses/summary-by-category (getExpenseSummaryByCategory). */
  @Get([EXPENSE_SUMMARY_ROUTES.admin, EXPENSE_SUMMARY_ROUTES.manager])
  summary(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getExpenseSummaryByCategory(req as never, res as never);
  }

  /** GET /expenses (getExpenses). */
  @Get([EXPENSES_ROUTES.admin, EXPENSES_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getExpenses(req as never, res as never);
  }

  /** POST /expenses (createExpense). */
  @Post([EXPENSES_ROUTES.admin, EXPENSES_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createExpense(req as never, res as never);
  }

  /** GET /expenses/:expenseId (getExpenseById). */
  @Get([EXPENSE_BY_ID_ROUTES.admin, EXPENSE_BY_ID_ROUTES.manager])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getExpenseById(req as never, res as never);
  }

  /** PUT /expenses/:expenseId (updateExpense). */
  @Put([EXPENSE_BY_ID_ROUTES.admin, EXPENSE_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateExpense(req as never, res as never);
  }

  /** POST /expenses/:expenseId/cancel (cancelExpense). */
  @Post([EXPENSE_CANCEL_ROUTES.admin, EXPENSE_CANCEL_ROUTES.manager])
  cancel(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.cancelExpense(req as never, res as never);
  }

  /** DELETE /expenses/:expenseId/permanent (deleteExpensePermanentlyHandler). The handler refuses a manager. */
  @Delete([EXPENSE_PERMANENT_ROUTES.admin, EXPENSE_PERMANENT_ROUTES.manager])
  deletePermanently(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteExpensePermanentlyHandler(req as never, res as never);
  }

  /** DELETE /expenses/:expenseId: the same cancelExpense as the POST above. */
  @Delete([EXPENSE_BY_ID_ROUTES.admin, EXPENSE_BY_ID_ROUTES.manager])
  cancelByDelete(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.cancelExpense(req as never, res as never);
  }
}
