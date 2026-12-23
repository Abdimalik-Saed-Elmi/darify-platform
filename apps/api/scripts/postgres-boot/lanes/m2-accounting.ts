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
import { authorize } from "@/middlewares/auth";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { getBalanceSheet, getBooksSettings, getChart, getExpensesBreakdown, getHealthCheck, getJournalEntry, getLedgerAccountHistoryHandler, getLedgerAccounts, getManualJournals, getOpeningBalancesHandler, getProfitAndLoss, getSplitProblems, getSystemStartChangePreview, getSystemStartPreview, getTenantBalances, getTenantReceivable, getTrialBalance } from "@/controller/admin/accounting/AccountingController";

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
 * ADR-060: the 5 reads of expenses, on both mounts, are served by NestJS (src/business/pm/expenses); Expense.Routes.ts is
 * deleted. serve-aggregate.ts serves them through the production composition root and adds these claims to the route table.
 */
export const ported = [
  "GET /api/v1/admin/expenses/categories",
  "GET /api/v1/admin/expenses/categories/:categoryId",
  "GET /api/v1/admin/expenses/summary-by-category",
  "GET /api/v1/admin/expenses",
  "GET /api/v1/admin/expenses/:expenseId",
  "GET /api/v1/manager/expenses/categories",
  "GET /api/v1/manager/expenses/categories/:categoryId",
  "GET /api/v1/manager/expenses/summary-by-category",
  "GET /api/v1/manager/expenses",
  "GET /api/v1/manager/expenses/:expenseId",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-accounting`, PORTED BY TICKET 66 from origin/m2-accounting-hygiene-1126 (8044d740):
   * the 27 read routes of admin/accounting (17), admin/expenses (5) and manager/expenses (5), at
   * the paths routes/admin/index.ts:216 and :228 and routes/manager/Manager.Routes.ts:102 mount
   * them (line numbers re-read on main at ticket 66; unchanged). Its block, unchanged:
   *
   * ADR-060: the ten expenses reads are NestJS's now (`ported`, above); the 17 accounting reads stay here.
   *
   * `authenticate` is replaced as in every lane; everything else is the application's own, in its
   * own order: requireWritableCompany + authorize(ADMIN). The router is BUILT from the application's
   * own handler functions because importing it whole would mount its money WRITE routes.
   * registerBooksModulePorts() is the application's own composition root (src/index.ts):
   * without it four accounting routes 500 on BOTH sides, which is identical and proves nothing.
   *
   * NOT PORTED: the branch's `accountingCoveragePlantTarget` hook in serve-aggregate.ts, which only
   * the coverage PLANT used. Ticket 66 runs retakes, not plants; serve-aggregate.ts is untouched.
   */
  registerBooksModulePorts();

  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/accounting", accountingReadRoutes()); //                   admin/index.ts:228
  app.use("/api/v1/admin", admin);
  return;
}
