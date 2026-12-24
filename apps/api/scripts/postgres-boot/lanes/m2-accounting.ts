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

/**
 * ADR-060: the 5 reads of expenses, on both mounts, are served by NestJS (src/business/pm/expenses); Expense.Routes.ts is
 * deleted. So are the 17 reads of /accounting (src/business/books/accounting). serve-aggregate.ts serves them through the production composition root and adds these claims to the route table.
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
  "GET /api/v1/admin/accounting/settings",
  "GET /api/v1/admin/accounting/system-start/preview",
  "GET /api/v1/admin/accounting/system-start/change-preview",
  "GET /api/v1/admin/accounting/chart",
  "GET /api/v1/admin/accounting/tenant-balances",
  "GET /api/v1/admin/accounting/tenant-receivable",
  "GET /api/v1/admin/accounting/split-problems",
  "GET /api/v1/admin/accounting/ledger-accounts",
  "GET /api/v1/admin/accounting/ledger-accounts/:ledgerAccountId/history",
  "GET /api/v1/admin/accounting/journal-entries/:entryId",
  "GET /api/v1/admin/accounting/manual-journals",
  "GET /api/v1/admin/accounting/opening-balances",
  "GET /api/v1/admin/accounting/reports/balance-sheet",
  "GET /api/v1/admin/accounting/reports/profit-and-loss",
  "GET /api/v1/admin/accounting/reports/expenses",
  "GET /api/v1/admin/accounting/reports/trial-balance",
  "GET /api/v1/admin/accounting/reports/health-check",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-accounting`, PORTED BY TICKET 66 from origin/m2-accounting-hygiene-1126 (8044d740):
   * the 27 read routes of admin/accounting (17), admin/expenses (5) and manager/expenses (5), at
   * the paths routes/admin/index.ts:216 and :228 and routes/manager/Manager.Routes.ts:102 mount
   * them (line numbers re-read on main at ticket 66; unchanged). Its block, unchanged:
   *
   * ADR-060: all 27 are NestJS's now (`ported`, above), so nothing is mounted here.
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
  // ADR-060: the reads this mounted at /accounting are `ported` claims above.
  app.use("/api/v1/admin", admin);
  return;
}
