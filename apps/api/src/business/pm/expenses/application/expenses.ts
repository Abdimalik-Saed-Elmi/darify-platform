/**
 * PM'S EXPENSES ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions Expense.Routes.ts called, UNCHANGED and where they were
 * (src/controller/admin/expense/ExpenseController.ts). Each reads the request and writes the response itself, so every
 * check runs in the same order, with the same transactions, postings, audit rows and answers. The controller is given
 * them by token and never imports infrastructure (ADR-057's layer rule); the guard chains are the composition root's
 * (src/routes/nest/binders/expenses.ts), as the router file's mounts owned them.
 */
export const EXPENSE_HANDLERS = Symbol("EXPENSE_HANDLERS");

export type ExpenseHandler = (req: never, res: never) => Promise<unknown>;

export interface ExpenseHandlers {
  getExpenseCategories: ExpenseHandler;
  createExpenseCategory: ExpenseHandler;
  getExpenseCategoryById: ExpenseHandler;
  updateExpenseCategory: ExpenseHandler;
  deleteExpenseCategory: ExpenseHandler;
  getExpenseSummaryByCategory: ExpenseHandler;
  getExpenses: ExpenseHandler;
  createExpense: ExpenseHandler;
  getExpenseById: ExpenseHandler;
  updateExpense: ExpenseHandler;
  cancelExpense: ExpenseHandler;
  deleteExpensePermanentlyHandler: ExpenseHandler;
}
