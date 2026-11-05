import { Router } from "express";
import {
  getExpenseCategories,
  getExpenseCategoryById,
  createExpenseCategory,
  updateExpenseCategory,
  deleteExpenseCategory,
  getExpenses,
  getExpenseSummaryByCategory,
  getExpenseById,
  createExpense,
  updateExpense,
  cancelExpense,
  deleteExpensePermanentlyHandler,
} from "@/controller/admin/expense/ExpenseController";

const ExpenseRoute = Router({ mergeParams: true });

// Expense categories (register before /:expenseId)
ExpenseRoute.get("/categories", getExpenseCategories);
ExpenseRoute.post("/categories", createExpenseCategory);
ExpenseRoute.get("/categories/:categoryId", getExpenseCategoryById);
ExpenseRoute.put("/categories/:categoryId", updateExpenseCategory);
ExpenseRoute.delete("/categories/:categoryId", deleteExpenseCategory);

// Expenses (static paths before /:expenseId)
ExpenseRoute.get("/summary-by-category", getExpenseSummaryByCategory);
ExpenseRoute.get("/", getExpenses);
ExpenseRoute.post("/", createExpense);
ExpenseRoute.get("/:expenseId", getExpenseById);
ExpenseRoute.put("/:expenseId", updateExpense);
ExpenseRoute.post("/:expenseId/cancel", cancelExpense);
ExpenseRoute.delete("/:expenseId/permanent", deleteExpensePermanentlyHandler);
ExpenseRoute.delete("/:expenseId", cancelExpense);

export default ExpenseRoute;
