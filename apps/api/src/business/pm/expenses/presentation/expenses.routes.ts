/**
 * The paths NestJS serves for pm's Expenses and Expense Categories, written ONCE (ADR-060). The controller registers them
 * and the composition root (src/routes/nest/binders/expenses.ts) puts each mount's legacy guard chain in front of exactly
 * these paths:
 *
 *   /admin/expenses...    the admin mount's guards, then requirePmForWrites("/expenses")
 *   /manager/expenses...  the manager mount's guards (requireManagerScope included), then the same gate
 *
 * (Expense.Routes.ts, one router on both mounts.)
 */
const on = <P extends string>(rest: P) => ({ admin: `api/v1/admin/expenses${rest}`, manager: `api/v1/manager/expenses${rest}` }) as const;

export const EXPENSES_ROUTES = on("");
export const EXPENSE_CATEGORIES_ROUTES = on("/categories");
export const EXPENSE_CATEGORY_BY_ID_ROUTES = on("/categories/:categoryId");
export const EXPENSE_SUMMARY_ROUTES = on("/summary-by-category");
export const EXPENSE_BY_ID_ROUTES = on("/:expenseId");
export const EXPENSE_CANCEL_ROUTES = on("/:expenseId/cancel");
export const EXPENSE_PERMANENT_ROUTES = on("/:expenseId/permanent");
