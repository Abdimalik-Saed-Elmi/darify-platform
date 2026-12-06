/*
 * THE HARNESS LANE `m2-accounting` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";
import { authorize } from "@/middlewares/auth";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { getBalanceSheet, getBooksSettings, getChart, getExpensesBreakdown, getHealthCheck, getJournalEntry, getLedgerAccountHistoryHandler, getLedgerAccounts, getManualJournals, getOpeningBalancesHandler, getProfitAndLoss, getSplitProblems, getSystemStartChangePreview, getSystemStartPreview, getTenantBalances, getTenantReceivable, getTrialBalance } from "@/controller/admin/accounting/AccountingController";
import { getExpenseById, getExpenseCategories, getExpenseCategoryById, getExpenseSummaryByCategory, getExpenses } from "@/controller/admin/expense/ExpenseController";

/**
 * The 17 reads of `Accounting.Routes.ts`, at its own paths and in its own registration order, with
 * its 12 write registrations left out. `mergeParams: true` as the application's own Router has it.
 */
function accountingReadRoutes(): Router {
  const r = Router({ mergeParams: true });
  r.get("/settings", getBooksSettings);
  r.get("/system-start/preview", getSystemStartPreview);
  r.get("/system-start/change-preview", getSystemStartChangePreview);
  r.get("/chart", getChart);
  r.get("/tenant-balances", getTenantBalances);
  r.get("/tenant-receivable", getTenantReceivable);
  r.get("/split-problems", getSplitProblems);
  r.get("/ledger-accounts", getLedgerAccounts);
  r.get("/ledger-accounts/:ledgerAccountId/history", getLedgerAccountHistoryHandler);
  r.get("/journal-entries/:entryId", getJournalEntry);
  r.get("/manual-journals", getManualJournals);
  r.get("/opening-balances", getOpeningBalancesHandler);
  r.get("/reports/balance-sheet", getBalanceSheet);
  r.get("/reports/profit-and-loss", getProfitAndLoss);
  r.get("/reports/expenses", getExpensesBreakdown);
  r.get("/reports/trial-balance", getTrialBalance);
  r.get("/reports/health-check", getHealthCheck);
  return r;
}

/**
 * The 5 reads of `Expense.Routes.ts`, at its own paths and in its own registration order - the
 * static `/categories` and `/summary-by-category` BEFORE `/:expenseId`, which is why the real file
 * says "register before /:expenseId" on two of its own lines.
 */
function expenseReadRoutes(): Router {
  const r = Router({ mergeParams: true });
  r.get("/categories", getExpenseCategories);
  r.get("/categories/:categoryId", getExpenseCategoryById);
  r.get("/summary-by-category", getExpenseSummaryByCategory);
  r.get("/", getExpenses);
  r.get("/:expenseId", getExpenseById);
  return r;
}

export function mount(app: Express): void {
  /*
   * M2 lane `m2-accounting`, PORTED BY TICKET 66 from origin/m2-accounting-hygiene-1126 (8044d740):
   * the 27 read routes of admin/accounting (17), admin/expenses (5) and manager/expenses (5), at
   * the paths routes/admin/index.ts:216 and :228 and routes/manager/Manager.Routes.ts:102 mount
   * them (line numbers re-read on main at ticket 66; unchanged). Its block, unchanged:
   *
   * `authenticate` is replaced as in every lane; everything else is the application's own, in its
   * own order: requireWritableCompany + authorize(ADMIN) on the admin portal, and
   * requireWritableCompany + checkRole([MANAGER]) + requireManagerScope on the manager portal.
   * requirePmForWrites("/expenses") is mounted on the admin expenses mount as admin/index.ts:216
   * mounts it (a pass-through for reads); Manager.Routes.ts:102 mounts /expenses WITHOUT it, and
   * this lane reproduces that asymmetry. The two routers are BUILT from the application's own
   * handler functions because importing them whole would mount 19 money WRITE routes. ONE
   * expenseReadRoutes instance is mounted twice, as the application mounts one Expense.Routes.ts
   * twice. registerBooksModulePorts() is the application's own composition root (src/index.ts):
   * without it four accounting routes 500 on BOTH sides, which is identical and proves nothing.
   *
   * NOT PORTED: the branch's `accountingCoveragePlantTarget` hook in serve-aggregate.ts, which only
   * the coverage PLANT used. Ticket 66 runs retakes, not plants; serve-aggregate.ts is untouched.
   */
  registerBooksModulePorts();
  const expenses = expenseReadRoutes();

  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/expenses", requirePmForWrites("/expenses"), expenses); // admin/index.ts:216
  admin.use("/accounting", accountingReadRoutes()); //                   admin/index.ts:228
  app.use("/api/v1/admin", admin);

  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  manager.use("/expenses", expenses); //                          Manager.Routes.ts:102, NO pm gate
  app.use("/api/v1/manager", manager);
  return;
}
