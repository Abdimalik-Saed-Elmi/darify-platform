import { Module, type DynamicModule } from "@nestjs/common";
import {
  cancelExpense,
  createExpense,
  createExpenseCategory,
  deleteExpenseCategory,
  deleteExpensePermanentlyHandler,
  getExpenseById,
  getExpenseCategories,
  getExpenseCategoryById,
  getExpenses,
  getExpenseSummaryByCategory,
  updateExpense,
  updateExpenseCategory,
} from "@/controller/admin/expense/ExpenseController";
import { EXPENSE_HANDLERS, type ExpenseHandlers } from "./application/expenses";
import { ExpensesController } from "./presentation/expenses.controller";

/** The handlers, bound to the port by token. */
export const expenseHandlers: ExpenseHandlers = {
  getExpenseCategories,
  createExpenseCategory,
  getExpenseCategoryById,
  updateExpenseCategory,
  deleteExpenseCategory,
  getExpenseSummaryByCategory,
  getExpenses,
  createExpense,
  getExpenseById,
  updateExpense,
  cancelExpense,
  deleteExpensePermanentlyHandler,
} as unknown as ExpenseHandlers;

/**
 * PM'S EXPENSES MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chains (each mount's, and
 * the admin mount's pm write gate) are the composition root's, exactly as the Express mounts owned them.
 */
@Module({})
export class ExpensesModule {
  static register(): DynamicModule {
    return {
      module: ExpensesModule,
      controllers: [ExpensesController],
      providers: [{ provide: EXPENSE_HANDLERS, useValue: expenseHandlers }],
    };
  }
}
