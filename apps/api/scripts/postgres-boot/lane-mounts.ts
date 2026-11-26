/*
 * THE HARNESS'S MOUNTS, ONE LANE AT A TIME.
 *
 * serve-aggregate.ts serves the APPLICATION'S OWN routers at the APPLICATION'S OWN paths - that is
 * the whole value of the harness, and the reason a PASS from the comparator above it is a statement
 * about the application rather than about a reimplementation. What changes between workers is WHICH
 * routers, so the mounting is a lane here instead of an edit to the server.
 *
 *   m1c              - M1a/M1c's two admin routers, UNCHANGED. Adding lanes must not move M1c, and
 *                      this function is byte-for-byte the two `app.use` lines it has always had.
 *   m2-core-manager  - M2 worker `m2-core-manager`: the 27 read routes of manager/buildings,
 *                      manager/units, manager/owners, manager/units-of-measure,
 *                      property-owner/units, utility/units, utility/my-companies and
 *                      utility/occupied-units, at the paths src/index.ts, Manager.Routes.ts,
 *                      PropertyOwner.Routes.ts and utility/index.ts mount them.
 *
 * WHAT IS HARNESS IN THE m2-core-manager LANE, declared here rather than left to be discovered:
 *
 *   1. `authenticate` is replaced, exactly as in M1c: the real middleware verifies a JWT and
 *      hydrates req.user from the database. serve-aggregate.ts sets req.user from headers instead.
 *      NOTHING ELSE about the request changes - and in particular `checkRole` and
 *      `requireManagerScope` are the APPLICATION'S OWN middleware, mounted here in the application's
 *      own order, because a manager's building scope is precisely what this lane exists to compare.
 *      `requireWritableCompany` is mounted too; it is a pass-through for every non-mutating method
 *      (middlewares/company-access.ts:12-15), so on a GET-only lane it is the real one doing the
 *      real nothing.
 *   2. Two routers are BUILT HERE rather than imported: PropertyOwner.Routes.ts and
 *      utility/index.ts register their handlers directly on their top-level router, alongside ~40
 *      other routes and every write route in those portals. Importing them whole would put several
 *      hundred GET registrations into the route table, and the comparator fails a run where any read
 *      route has no request plan - so the coverage claim would be unmeetable and the WRITE routes the
 *      owner excluded from M2 by name would be mounted. These two routers therefore register THE
 *      APPLICATION'S OWN HANDLER FUNCTIONS, by import, at THE APPLICATION'S OWN PATHS, with the
 *      application's own `checkRole`. No handler, validation or service is re-implemented; what is
 *      harness is the subset, and the subset is these eight groups.
 *
 *   m2-accounting    - M2 worker `m2-accounting`: the 27 read routes of admin/accounting (17),
 *                      admin/expenses (5) and manager/expenses (5), at the paths
 *                      routes/admin/index.ts:216 and :228 and routes/manager/Manager.Routes.ts:102
 *                      mount them.
 *
 * WHAT IS HARNESS IN THE m2-accounting LANE, declared here rather than left to be discovered:
 *
 *   1. `authenticate` is replaced, exactly as in M1c and for the same reason. Everything else in
 *      the chain is the application's own, in the application's own order: `requireWritableCompany`
 *      and `authorize(ADMIN)` on the admin portal, and `requireWritableCompany` +
 *      `checkRole([MANAGER])` + `requireManagerScope` on the manager portal.
 *      `requirePmForWrites("/expenses")` is mounted on the admin expenses mount as
 *      routes/admin/index.ts:216 mounts it; it returns `next()` for every read method
 *      (areas/platform/access/pm-write-gate.ts:116), so on a GET-only lane it is the real gate
 *      doing the real nothing. Manager.Routes.ts:102 mounts `/expenses` WITHOUT that gate, and this
 *      lane reproduces that asymmetry rather than tidying it.
 *   2. Two routers are BUILT HERE rather than imported, for the reason the core-manager lane gives
 *      above: `Accounting.Routes.ts` registers 12 WRITE routes beside its 17 reads and
 *      `Expense.Routes.ts` registers 7 beside its 5. The owner excluded writes from M2 BY NAME, so
 *      importing either router whole would mount `POST /catch-up`, `POST /manual-journals`,
 *      `POST /opening-balances/confirm` and the rest - every one of them a money WRITE. These two
 *      routers therefore register THE APPLICATION'S OWN HANDLER FUNCTIONS, by import, at THE
 *      APPLICATION'S OWN PATHS, in the application's own registration order (the static paths
 *      before `/:expenseId` and `/:ledgerAccountId/...`, which is load-bearing: `/categories`
 *      registered after `/:expenseId` would be swallowed by it). No handler, validation or service
 *      is re-implemented.
 *   3. ONE `expenseReadRoutes` INSTANCE is mounted twice, under /api/v1/admin and /api/v1/manager,
 *      because the application mounts one `Expense.Routes.ts` instance twice. That is the whole
 *      point of carrying both groups: the five handlers are identical and only the middleware chain
 *      above them differs, so a scope filter that behaved differently on PostgreSQL shows up as the
 *      manager's five answers diverging while the admin's five do not.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";

// ---- m1c -------------------------------------------------------------------------------------
import { buildingCoreRoutes, buildingUnitsRoutes } from "@/routes/admin/building/Building.Routes";

// ---- m2-core-manager -------------------------------------------------------------------------
import {
  managerBuildingCoreRoutes,
  buildingMaintenanceRoutes,
} from "@/routes/admin/building/Building.Routes";
import unitCompanyRoutes from "@/routes/admin/unit/UnitCompany.Routes";
import ownershipUnderUnitRoutes from "@/routes/admin/unit/OwnershipUnderUnit.Routes";
import leaseUnderUnitRoutes from "@/routes/admin/lease/LeaseUnderUnit.Routes";
import {
  assignmentRouter as unitAssignmentRoutes,
  feeSettingsRouter as unitFeeSettingsRoutes,
} from "@/routes/admin/owner/UnitOwnerExtras.Routes";
import ownerRoutes from "@/routes/admin/owner/Owner.Routes";
import unitsOfMeasureRoutes from "@/routes/admin/inventory/UnitsOfMeasure.Routes";
import {
  getPropertyOwnerUnitById,
  listPropertyOwnerUnits,
} from "@/controller/property-owner/PropertyOwnerController";
import {
  getUnitBillingContext,
  getUnitPendingBills,
  listMyUtilityCompanies,
  listOccupiedUnitsForBilling,
} from "@/controller/utility/UtilityPortalController";
import { getUnitStatementReminderContextHandler } from "@/controller/utility/UnitStatementReminderController";

// ---- m2-accounting ---------------------------------------------------------------------------
import { authorize } from "@/middlewares/auth";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import hrmRoutes from "@/routes/admin/hrm/Hrm.Routes";
import posRoutes from "@/routes/admin/pos/Pos.Routes";
import branchRoutes from "@/routes/admin/branch/Branch.Routes";
import branchUserRoutes from "@/routes/admin/branch/BranchUsers.Routes";
import branchReportRoutes from "@/routes/admin/branch/BranchReport.Routes";
import {
  getBalanceSheet,
  getBooksSettings,
  getChart,
  getExpensesBreakdown,
  getHealthCheck,
  getJournalEntry,
  getLedgerAccountHistoryHandler,
  getLedgerAccounts,
  getManualJournals,
  getOpeningBalancesHandler,
  getProfitAndLoss,
  getSplitProblems,
  getSystemStartChangePreview,
  getSystemStartPreview,
  getTenantBalances,
  getTenantReceivable,
  getTrialBalance,
} from "@/controller/admin/accounting/AccountingController";
import {
  getExpenseById,
  getExpenseCategories,
  getExpenseCategoryById,
  getExpenseSummaryByCategory,
  getExpenses,
} from "@/controller/admin/expense/ExpenseController";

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

/*
 * THE COVERAGE PLANT NEEDS A ROUTER THIS LANE ACTUALLY MOUNTS. serve-aggregate.ts plants an N+1th
 * GET to prove the comparator fails a run with an unplanned read route; the m2-accounting lane
 * mounts neither of the two Building routers the other lanes plant on, so a plant there would
 * register on an unmounted Router instance, never be enumerated, and the coverage plant would be a
 * plant that cannot redden. The instance this lane mounted is therefore recorded here.
 */
let mountedAccountingRoutes: Router | null = null;
export function accountingCoveragePlantTarget(): { router: Router; prefix: string } | null {
  return mountedAccountingRoutes ? { router: mountedAccountingRoutes, prefix: "/api/v1/admin/accounting" } : null;
}

export const LANES = ["m1c", "m2-core-manager", "m2-accounting", "m2-hrm-branches", "m2-pos"] as const;
export type Lane = (typeof LANES)[number];

export function mountLane(app: Express, lane: string): void {
  if (lane === "m1c") {
    // ---- M1a / M1c, unchanged -----------------------------------------------------------------
    app.use("/api/v1/admin/buildings", buildingCoreRoutes);
    app.use("/api/v1/admin/buildings/:buildingId/units", buildingUnitsRoutes);
    return;
  }

  if (lane === "m2-core-manager") {
    // ---- the manager portal, in Manager.Routes.ts's own middleware order and mount order -----
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    // Manager.Routes.ts:71-74 - the specific /units/:unitId/* mounts come BEFORE /units.
    manager.use("/units/:unitId/leases", leaseUnderUnitRoutes);
    manager.use("/units/:unitId/ownerships", ownershipUnderUnitRoutes);
    manager.use("/units/:unitId/assignment", unitAssignmentRoutes);
    manager.use("/units/:unitId/fee-settings", unitFeeSettingsRoutes);
    manager.use("/owners", ownerRoutes);
    manager.use("/units", unitCompanyRoutes);
    manager.use("/buildings", managerBuildingCoreRoutes);
    manager.use("/buildings/:buildingId/units", buildingUnitsRoutes);
    manager.use("/buildings/:buildingId/maintenance-requests", buildingMaintenanceRoutes);
    manager.use("/units-of-measure", unitsOfMeasureRoutes);
    app.use("/api/v1/manager", manager);

    // ---- the property-owner portal: the two unit reads, at PropertyOwner.Routes.ts's paths ----
    const propertyOwner = Router();
    propertyOwner.use(requireWritableCompany);
    propertyOwner.use(checkRole([UserRole.PROPERTY_OWNER]));
    propertyOwner.get("/units", listPropertyOwnerUnits);
    propertyOwner.get("/units/:unitId", getPropertyOwnerUnitById);
    app.use("/api/v1/property-owner", propertyOwner);

    // ---- the utility portal: the five reads of these groups, at utility/index.ts's paths ------
    const utility = Router();
    utility.use(requireWritableCompany);
    utility.use(checkRole([UserRole.UTILITY_ADMIN]));
    utility.get("/my-companies", listMyUtilityCompanies);
    utility.get("/occupied-units", listOccupiedUnitsForBilling);
    utility.get("/units/:unitId/pending-bills", getUnitPendingBills);
    utility.get("/units/:unitId/statement-reminder-context", getUnitStatementReminderContextHandler);
    utility.get("/units/:unitId/billing-context", getUnitBillingContext);
    app.use("/api/v1/utility", utility);
    return;
  }

  if (lane === "m2-accounting") {
    /*
     * THE BOOKS' COMPOSITION ROOT, AND IT IS THE APPLICATION'S OWN (src/index.ts:33).
     *
     * THE FINDING THAT PUT THIS LINE HERE, and it is the exact trap the brief names. Without it,
     * `/ledger-accounts/:id/history`, `/journal-entries/:id`, `/opening-balances` and
     * `/reports/health-check` answered 500 on BOTH SIDES - "Books: no source describer registered
     * for INVOICE, PAYMENT, ... Register the module ports before reading the accounting screens" -
     * and then an uncaught throw killed both harness processes mid-run. Had they merely 500'd, the
     * comparator would have found the two sides BYTE-IDENTICAL on four of the seventeen accounting
     * routes and the run would have looked like a pass. IDENTICAL BECAUSE BOTH SIDES ERROR IS NOT A
     * PASS, and this is what that failure mode looks like from the inside.
     *
     * `registerBooksModulePorts` is the application's own function, idempotent, and its own doc
     * comment names the harnesses that call it: "Called by the app (src/index.ts), the
     * golden-master harness, the demo seed". It is called ONLY in this lane's branch, so neither
     * M1c nor m2-core-manager has a port registered that it did not have before.
     */
    registerBooksModulePorts();

    // ONE instance, mounted twice, exactly as the application mounts Expense.Routes.ts twice.
    const expenses = expenseReadRoutes();

    // ---- the admin portal, in routes/admin/index.ts's own middleware and mount order --------
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/expenses", requirePmForWrites("/expenses"), expenses); // admin/index.ts:216
    mountedAccountingRoutes = accountingReadRoutes();
    admin.use("/accounting", mountedAccountingRoutes); //                  admin/index.ts:228
    app.use("/api/v1/admin", admin);

    // ---- the manager portal, in Manager.Routes.ts's own middleware order -------------------
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/expenses", expenses); //                         Manager.Routes.ts:102, NO pm gate
    app.use("/api/v1/manager", manager);
    return;
  }

  if (lane === "m2-hrm-branches") {
    /*
     * admin/hrm (17 GET) and admin/branches (11 GET), mounted with THE APPLICATION'S OWN ROUTERS in
     * routes/admin/index.ts's own middleware order (:100-104, minus `authenticate`, which the
     * harness replaces with its header-driven req.user exactly as every other lane does) and its
     * own mount order (:204-210 for /branches, :226 for /hrm). The routers are not re-declared
     * here: a hand-built read-only copy is a second route table that can drift from the first.
     * Their write registrations come along and are never called - M2 is GET only - and the
     * route-table proof counts GET registrations only.
     *
     * `registerBooksModulePorts` IS CALLED because src/index.ts:53 calls it, and a missing
     * registration is the known way to make both sides fail identically. Payroll posts to the
     * books through hr-books-adapter, whose describer that call registers.
     */
    registerBooksModulePorts();
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/branches/:branchId/users", branchUserRoutes); //                admin/index.ts:204
    admin.use("/branches/:branchId/reports", branchReportRoutes); //            admin/index.ts:205
    admin.use("/branches/:branchId/units", buildingUnitsRoutes); //             admin/index.ts:206
    admin.use(
      "/branches/:branchId/maintenance-requests",
      requirePmForWrites("/branches/:branchId/maintenance-requests"),
      buildingMaintenanceRoutes,
    ); //                                                                       admin/index.ts:207
    admin.use("/branches", branchRoutes); //                                    admin/index.ts:210
    admin.use("/hrm", hrmRoutes); //                                            admin/index.ts:226
    app.use("/api/v1/admin", admin);
    return;
  }

  if (lane === "m2-pos") {
    /*
     * admin/pos (11 GET) and manager/pos (11 GET): ONE `Pos.Routes.ts` instance mounted twice,
     * exactly as the application mounts it (routes/admin/index.ts:222 and Manager.Routes.ts:106),
     * each under its own portal's middleware chain in that file's own order, minus
     * `authenticate`, which the harness replaces with its header-driven req.user as every lane
     * does. The router is the application's own, so its write registrations come along and are
     * never called - M2 is GET only - and the route-table proof counts GET registrations only.
     *
     * `registerBooksModulePorts` IS CALLED because src/index.ts calls it, and a missing
     * registration is the known way to make both sides fail identically.
     */
    registerBooksModulePorts();
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/pos", posRoutes); //                                 routes/admin/index.ts:222
    app.use("/api/v1/admin", admin);

    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/pos", posRoutes); //                               Manager.Routes.ts:106
    app.use("/api/v1/manager", manager);
    return;
  }

  throw new Error(`unknown harness lane ${JSON.stringify(lane)}; the lanes are ${LANES.join(", ")}`);
}
