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
 *   m2-settings      - M2 lane `m2-settings`: the 15 read routes of global/settings (9) and
 *                      utility/settings (6). integrationSettingsRoutes, emailTemplatesRoutes,
 *                      settings-integration.Routes and pdf.Routes are the APPLICATION'S OWN routers,
 *                      imported whole (none of them calls `authenticate` itself; their write
 *                      registrations are mounted too, and the comparator issues and enumerates GETs
 *                      only). settingsRoutes.ts is NOT imported whole, because it calls the real
 *                      `authenticate` (a JWT check) on its own router: its three GET handlers are
 *                      registered here, by import, at its own paths, behind its own
 *                      authorize(GLOBAL_ADMIN) - so a request to /settings/integrations/* passes
 *                      through that authorize exactly as it does in routes/global/index.ts, where
 *                      /settings is mounted first. Likewise GET /utility/settings is the
 *                      application's own getUtilitySettings at utility/index.ts's path, behind its
 *                      requireWritableCompany and checkRole([UTILITY_ADMIN]).
 *   m2-inventory     - M2 lane `m2-inventory`: the 18 read routes of admin/inventory and
 *                      manager/inventory. ONE router, the application's own Inventory.Routes.ts,
 *                      mounted twice: under admin/index.ts's router-level middleware
 *                      (requireWritableCompany, authorize(ADMIN)) and under Manager.Routes.ts's
 *                      (requireWritableCompany, checkRole([MANAGER]), requireManagerScope), in each
 *                      file's own order. `authenticate` is replaced by the header middleware exactly
 *                      as for every other lane. The router's WRITE registrations are mounted too
 *                      (it is imported whole); the comparator issues GETs only and enumerates GETs.
 *   m2-tenancy-people - M2 lane `m2-tenancy-people` (tickets 46 and 61): all 24 read routes of
 *                      admin/ and manager/ unit-assignments, tenants, tenants/:tenantId,
 *                      tenants/:tenantId/leases, tenants/:tenantId/documents, users, users/:userId,
 *                      unit-types and facilities, and admin/ persons, the application's own routers
 *                      imported whole. Five manager reads answer 500 on MongoDB itself; they are
 *                      mounted under the owner's ruling #25(a) and their difference is declared.
 *   m2-auth-audit    - M2 lane `m2-auth-audit` (ticket 52): the 11 read routes of auth/ (check,
 *                      profile, invitation/:token, reservation-link/:token - the handlers by import,
 *                      no rate limiter) and global/ and admin/ audit-logs (their routers whole).
 *   m2-accounting    - ticket 66, ported from origin/m2-accounting-hygiene-1126: the 27 read routes of
 *                      admin/accounting (17), admin/expenses (5) and manager/expenses (5).
 *   m2-core-admin, m2-financial-admin, m2-financial-manager, m2-admin-reports, m2-reports-manager,
 *   m2-hrm-branches, m2-pos - ticket 66, each ported from its own Nov-26 branch (named in its block).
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

// ---- m2-settings ----------------------------------------------------------------------------
import { authorize } from "@/middlewares/auth";
import {
  exportSystemConfig,
  getSystemHealth,
  getSystemSettings,
} from "@/controller/global/settings/SettingsController";
import integrationSettingsRoutes from "@/routes/global/integrationSettingsRoutes";
import emailTemplatesRoutes from "@/routes/global/email-templates.Routes";
import { getUtilitySettings } from "@/controller/utility/UtilityPortalController";
import utilitySettingsIntegrationRoutes from "@/routes/utility/settings-integration.Routes";
import utilityPdfRoutes from "@/routes/utility/pdf.Routes";

// ---- m2-inventory ----------------------------------------------------------------------------

// ---- m2-associations -------------------------------------------------------------------------
import associationStatementRoutes from "@/routes/admin/association/AssociationStatement.Routes";
import associationRoutes from "@/routes/admin/association/Association.Routes";
import assocLevyRoutes from "@/routes/admin/assoc/Levy.Routes";
import levyPaymentRoutes from "@/routes/admin/assoc/LevyPayment.Routes";
import globalEntitlementRoutes from "@/routes/global/entitlementRoutes";
import { createAccount as createCashAndBankAccount } from "@/controller/admin/financial/AccountController";
// ---- m2-inventory ----------------------------------------------------------------------------
import inventoryRoutes from "@/routes/admin/inventory/Inventory.Routes";

// ---- m2-leases -------------------------------------------------------------------------------
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import leaseRoutes from "@/routes/admin/lease/Lease.Routes";
import { leaseTenantsUnderLeaseRouter } from "@/routes/admin/lease/LeaseTenant.Routes";
import { rentScheduleUnderLeaseRouter } from "@/routes/admin/rent/RentSchedule.Routes";
import leaseDocumentsRoutes from "@/routes/admin/lease/LeaseDocuments.Routes";
import {
  getTenantLease,
  listTenantLeasePayments,
  listTenantLeases,
  listTenantLeaseSchedules,
} from "@/controller/tenant/TenantPortalController";

// ---- m2-tenancy-people -----------------------------------------------------------------------
import companyUsersRoutes from "@/routes/admin/user/CompanyUsers.Routes";
import leaseUnderTenantRoutes from "@/routes/admin/lease/LeaseUnderTenant.Routes";
import tenantDocumentsRoutes from "@/routes/admin/tenant/TenantDocuments.Routes";
import facilityCompanyRoutes from "@/routes/admin/facility/FacilityCompany.Routes";
import unitTypeCompanyRoutes from "@/routes/admin/unit-type/UnitTypeCompany.Routes";
import personRoutes from "@/routes/admin/person/Person.Routes";
import tenantRoutes from "@/routes/admin/tenant/Tenant.Routes";
import unitAssignmentListRoutes from "@/routes/admin/owner/UnitAssignment.Routes";

// ---- m2-utility-billing ----------------------------------------------------------------------
import utilityCompanyRoutes from "@/routes/admin/utility/UtilityCompany.Routes";
import bulkUtilityBillRoutes from "@/routes/admin/utility/BulkUtilityBill.Routes";
import {
  getUtilityDashboard,
  listPropertyBuildings,
} from "@/controller/utility/UtilityPortalController";
import { getUtilityBill, listUtilityBills } from "@/controller/utility/UtilityBillController";
import {
  getUtilityBillReminderContextHandler,
  getUtilityBillSendContextHandler,
} from "@/controller/utility/UtilityBillReminderController";
import { getTenantUtilityBill, listTenantUtilityBills } from "@/controller/tenant/TenantPortalController";

// ---- m2-owner-tenant-financials --------------------------------------------------------------
import {
  getTenantInvoice,
  getTenantWaafiPaymentStatus,
  listTenantInvoices,
  listTenantPayments,
} from "@/controller/tenant/TenantInvoiceController";
import { getPropertyOwnerFinancialsOverview } from "@/controller/property-owner/PropertyOwnerFinancialsController";
import {
  getMyOwnerInvoice,
  getMyOwnerInvoicePayment,
  getOwnerPortalPdfContext,
  listMyOwnerInvoicePayments,
  listMyOwnerInvoices,
} from "@/controller/property-owner/PropertyOwnerInvoiceController";
import { getManagerFinancialsOverview } from "@/controller/manager/ManagerFinancialsController";

// ---- m2-global-platform ----------------------------------------------------------------------
import { getAllUsers, getUserById } from "@/controller/global/user/UserController";
import { getGlobalDashboardOverview } from "@/controller/global/dashboard/DashboardController";
import { getPlatformDashboard } from "@/controller/global/dashboard/PlatformDashboardController";
import platformAlarmRoutes from "@/routes/global/alarmRoutes";
import globalReportRoutes from "@/routes/global/report/Report.Routes";
import plansRoutes from "@/routes/global/plansRoutes";
import overridesRoutes from "@/routes/global/overridesRoutes";
import paymentsRoutes from "@/routes/global/paymentsRoutes";
import promoCodesRoutes from "@/routes/global/promoCodesRoutes";
import { getAdminPropertyDashboard } from "@/controller/admin/dashboard/DashboardController";
import companyAlarmRoutes from "@/routes/admin/alarm/Alarm.Routes";
import moduleAccessRoutes from "@/routes/admin/module-access/ModuleAccess.Routes";
import { getManagerDashboard, getManagerCommunication } from "@/controller/manager/ManagerController";
import { getTenantDashboard } from "@/controller/tenant/TenantPortalController";
import { getPropertyOwnerDashboard } from "@/controller/property-owner/PropertyOwnerController";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// ---- m2-messaging-webhooks -------------------------------------------------------------------
import smsAdminRoutes, { smsManagerRoutes } from "@/routes/admin/sms/SmsAdmin.Routes";
import outboundMessageRoutes from "@/routes/admin/message/OutboundMessage.Routes";
import communicationAdminRoutes from "@/routes/admin/communication/CommunicationAdmin.Routes";
import automationRoutes from "@/routes/admin/automation/Automation.Routes";
import notificationRoutes from "@/routes/global/notificationRoutes";
import hormuudWebhookRoutes from "@/routes/public/hormuudWebhook.routes";
import waafipayWebhookRoutes from "@/routes/public/waafipayWebhook.routes";
import waafipayPlatformWebhookRoutes from "@/routes/public/waafipayPlatformWebhook.routes";

/**
 * notificationRoutes.ts declares its handlers as module-local consts and calls the REAL `authenticate`
 * (a JWT check) on its own router, so it cannot be mounted whole. This takes THE APPLICATION'S OWN
 * handler function out of that router's own route table, by path and method - nothing re-implemented,
 * and src/ unchanged. A route that is not there is a boot failure, never a silent fallback.
 */
function handlerOf(router: Router, routePath: string, method: "get"): (...args: never[]) => unknown {
  const stack = (router as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (...args: never[]) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
  if (!layer || !layer.route) throw new Error(`m2-messaging-webhooks: the application's router has no ${method.toUpperCase()} ${routePath}`);
  const handlers = layer.route.stack;
  if (handlers.length !== 1) throw new Error(`m2-messaging-webhooks: ${method.toUpperCase()} ${routePath} has ${handlers.length} handlers; expected exactly 1`);
  return handlers[0].handle;
}

// ---- m2-maintenance-suppliers ------------------------------------------------------------------
import maintenanceCompanyRoutes from "@/routes/admin/maintenance/MaintenanceCompany.Routes";
import supplierRoutes from "@/routes/admin/supplier/Supplier.Routes";
import supplierAccountRoutes from "@/routes/admin/supplier/SupplierAccount.Routes";
import reservationRoutes from "@/routes/admin/lease/Reservation.Routes";
import pmBuildingAttachmentRoutes from "@/routes/admin/building/PmBuildingAttachment.Routes";
import { listTenantMaintenanceRequests } from "@/controller/tenant/TenantPortalController";
import {
  getPropertyOwnerMaintenanceById,
  listPropertyOwnerMaintenanceRequests,
} from "@/controller/property-owner/PropertyOwnerController";



// ---- m2-auth-audit ---------------------------------------------------------------------------
import { checkAuth, getProfile } from "@/controller/auth/AuthController";
import { checkInvitation } from "@/controller/auth/InvitationController";
import { viewReservationLink } from "@/controller/public/ReservationLinkPageController";
import globalAuditRoutes from "@/routes/global/auditRoutes";
import adminAuditRoutes from "@/routes/admin/audit/Audit.Routes";

// ---- m2-accounting (ticket 66: ported from origin/m2-accounting-hygiene-1126, 8044d740) -------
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

// ---- m2-core-admin (ticket 66: ported from origin/m2-core-admin-retake-0735, 6002c6a3) --------
import buildingBusinessesRoutes from "@/routes/admin/building/BuildingBusinesses.Routes";
import { unitHistoryRoutes } from "@/routes/admin/unit/UnitHandover.Routes";
import reservationUnderUnitRoutes from "@/routes/admin/lease/ReservationUnderUnit.Routes";
import globalBillingRoutes from "@/routes/global/billingRoutes";
import * as coreAdminCompanyController from "@/controller/global/company/CompanyController";
import { getCompanyTimeZoneOptions } from "@/controller/admin/setting/CompanyProfileController";

// ---- ticket 66: m2-financial-admin, m2-financial-manager, m2-admin-reports, m2-reports-manager,
// ---- m2-hrm-branches, m2-pos (each ported from its own Nov-26 branch; see each block) ----------
import financialRoutes from "@/routes/admin/financial/Financial.Routes";
import { ownerPaymentsRouter } from "@/routes/admin/owner/UnitAssignment.Routes";
import reportRoutes from "@/routes/admin/report/Report.Routes";
import hrmRoutes from "@/routes/admin/hrm/Hrm.Routes";
import branchRoutes from "@/routes/admin/branch/Branch.Routes";
import branchUserRoutes from "@/routes/admin/branch/BranchUsers.Routes";
import branchReportRoutes from "@/routes/admin/branch/BranchReport.Routes";
import posRoutes from "@/routes/admin/pos/Pos.Routes";

/**
 * TICKET 66: the application's own router, re-registered route by route IN ITS OWN ORDER with each
 * route's own handler stack, LESS the parked paths (each parked on its issue - see
 * ab-comparator/park-routes-port66.ts). A router with a non-route layer, or a parked path the router
 * does not hold, is a boot failure.
 */
export function routerParking(router: Router, parked: readonly string[], lane: string): Router {
  type RouteLayer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (...args: never[]) => unknown }> } };
  const stack = (router as unknown as { stack: RouteLayer[] }).stack;
  const out = Router();
  const seen = new Set<string>();
  for (const l of stack) {
    if (!l.route) throw new Error(`${lane}: the router has a non-route layer; parking by copy would drop it`);
    if (parked.includes(l.route.path)) {
      seen.add(l.route.path);
      continue;
    }
    for (const method of Object.keys(l.route.methods))
      (out as unknown as Record<string, (p: string, ...h: unknown[]) => void>)[method](l.route.path, ...l.route.stack.map((h) => h.handle));
  }
  for (const p of parked) if (!seen.has(p)) throw new Error(`${lane}: parked path ${p} is not on the router`);
  return out;
}

export const LANES = ["m1c", "m2-core-manager", "m2-settings", "m2-associations", "m2-associations-seed", "m2-inventory", "m2-leases", "m2-tenancy-people", "m2-utility-billing", "m2-owner-tenant-financials", "m2-global-platform", "m2-messaging-webhooks", "m2-maintenance-suppliers", "m2-auth-audit", "m2-accounting", "m2-core-admin", "m2-financial-admin", "m2-financial-manager", "m2-admin-reports", "m2-reports-manager", "m2-hrm-branches", "m2-pos"] as const;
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

  if (lane === "m2-settings") {
    // ---- routes/global/index.ts: authenticate (harness), authorize(GLOBAL_ADMIN), then the mounts
    // in that file's own order - /settings first, then /settings/integrations, /settings/email-templates.
    const global = Router();
    global.use(authorize(UserRole.GLOBAL_ADMIN));
    const settings = Router();
    // settingsRoutes.ts:14-15 - its own authenticate (harness) and authorize(GLOBAL_ADMIN).
    settings.use(authorize(UserRole.GLOBAL_ADMIN));
    settings.get("/system", getSystemSettings);
    settings.get("/health", getSystemHealth);
    settings.get("/export", exportSystemConfig);
    global.use("/settings", settings);
    global.use("/settings/integrations", integrationSettingsRoutes);
    global.use("/settings/email-templates", emailTemplatesRoutes);
    app.use("/api/v1/global", global);

    // ---- routes/utility/index.ts:41-52, in that file's own order -------------------------------
    const utility = Router();
    utility.use(requireWritableCompany);
    utility.use(checkRole([UserRole.UTILITY_ADMIN]));
    utility.get("/settings", getUtilitySettings);
    utility.use("/settings", utilitySettingsIntegrationRoutes);
    utility.use("/settings/pdf", utilityPdfRoutes);
    app.use("/api/v1/utility", utility);
    return;
  }

  if (lane === "m2-associations" || lane === "m2-associations-seed") {
    /*
     * M2 worker `m2-associations`: the 16 read routes of admin/associations and admin/assoc.
     *
     * The four application routers are mounted WHOLE, not as a subset: between them they register
     * exactly these 16 GETs and no other GET, so the coverage claim is meetable with the
     * application's own routers. Their write routes are therefore mounted too. The comparator issues
     * GETs only; the lane's seed (scripts/m2/seed-associations.mjs) is the only caller of the writes,
     * and only against the lane's own source copy, never against a compared database.
     *
     * The admin router's own middleware, in src/routes/admin/index.ts:100-104's order:
     * (authenticate - harness, as in every lane), requireWritableCompany, authorize(ADMIN). Then the
     * four mounts in admin/index.ts's own order (lines 162, 185, 230, 232). The order is load-bearing
     * because three of them share the "/associations" prefix.
     */
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/associations", associationStatementRoutes);
    admin.use("/associations", associationRoutes);
    admin.use("/assoc", assocLevyRoutes);
    admin.use("/associations/:associationId", levyPaymentRoutes);
    app.use("/api/v1/admin", admin);
    /*
     * THE SEED MOUNT, and only the seed's. `m2-associations-seed` is served ONLY by retake-
     * associations.sh's `seed` step, against the lane's own SOURCE COPY, never against a compared
     * database: the source holds the Company's `assoc` Entitlement as `suspended`, and the only
     * HTTP path the application has for changing an Entitlement is platform staff's
     * /global/entitlements (routes/global/entitlementRoutes.ts), behind GLOBAL_ADMIN
     * (routes/global/index.ts). Mounted with that role check, at that path, together with the one
     * Cash & Bank write the association's own money account needs. The compared harness
     * (`m2-associations`) does not mount it, so its route table is the 16 GETs and nothing else.
     */
    if (lane === "m2-associations-seed") {
      const global = Router();
      global.use(authorize(UserRole.GLOBAL_ADMIN));
      global.use("/entitlements", globalEntitlementRoutes);
      app.use("/api/v1/global", global);
      // The association banks into an account of its own (association-accounts.ts refuses one that
      // already holds Company money), and an account is made on the Cash & Bank screen's own route:
      // Financial.Routes.ts:137, `POST /financial/accounts`, under the same admin middleware.
      const seedAdmin = Router();
      seedAdmin.use(requireWritableCompany);
      seedAdmin.use(authorize(UserRole.ADMIN));
      seedAdmin.post("/financial/accounts", createCashAndBankAccount);
      app.use("/api/v1/admin", seedAdmin);
    }
    return;
  }

  if (lane === "m2-inventory") {
    // admin/index.ts:98-104 then :218 - authenticate (harness), requireWritableCompany, authorize(ADMIN).
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/inventory", inventoryRoutes);
    app.use("/api/v1/admin", admin);

    // Manager.Routes.ts:59-62 then its `/inventory` mount - the manager scope is the app's own.
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/inventory", inventoryRoutes);
    app.use("/api/v1/manager", manager);
    return;
  }

  if (lane === "m2-leases") {
    /*
     * M2 lane `m2-leases`: the 14 read routes of admin/leases, manager/leases and tenant/leases.
     *
     * admin: src/routes/admin/index.ts:100-104 then :167-172 - (authenticate: harness), then
     * requireWritableCompany, authorize(ADMIN), and the four lease mounts in that file's own order,
     * each behind its own requirePmForWrites (a pass-through for a GET, pm-write-gate.ts:116, mounted
     * so the chain is the application's). Only the four routers whose paths are in this lane are
     * mounted - /lease-tenants and /rent-schedules (the by-id routers) are not, because their GETs are
     * not this lane's. The routers are imported whole, so their WRITE registrations are mounted too;
     * the comparator issues GETs only and enumerates GETs.
     */
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/leases/:leaseId/lease-tenants", requirePmForWrites("/leases/:leaseId/lease-tenants"), leaseTenantsUnderLeaseRouter);
    admin.use("/leases/:leaseId/schedules", requirePmForWrites("/leases/:leaseId/schedules"), rentScheduleUnderLeaseRouter);
    admin.use("/leases/:leaseId/documents", requirePmForWrites("/leases/:leaseId/documents"), leaseDocumentsRoutes);
    admin.use("/leases", requirePmForWrites("/leases"), leaseRoutes);
    app.use("/api/v1/admin", admin);

    // manager: Manager.Routes.ts:57-60 then :81-85 - the same four routers, under the manager scope.
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/leases/:leaseId/lease-tenants", leaseTenantsUnderLeaseRouter);
    manager.use("/leases/:leaseId/schedules", rentScheduleUnderLeaseRouter);
    manager.use("/leases/:leaseId/documents", leaseDocumentsRoutes);
    manager.use("/leases", leaseRoutes);
    app.use("/api/v1/manager", manager);

    /*
     * tenant: TenantPortal.Routes.ts:27-35 - requireWritableCompany, checkRole([TENANT]), and the
     * four lease reads registered on the portal's top-level router alongside ~15 other routes. BUILT
     * HERE as m2-core-manager built the property-owner portal: the APPLICATION'S OWN HANDLER
     * FUNCTIONS, by import, at THE APPLICATION'S OWN PATHS, in its own registration order. What is
     * harness is the subset.
     */
    const tenant = Router();
    tenant.use(requireWritableCompany);
    tenant.use(checkRole([UserRole.TENANT]));
    tenant.get("/leases", listTenantLeases);
    tenant.get("/leases/:leaseId", getTenantLease);
    tenant.get("/leases/:leaseId/schedules", listTenantLeaseSchedules);
    tenant.get("/leases/:leaseId/payments", listTenantLeasePayments);
    app.use("/api/v1/tenant", tenant);
    return;
  }

  if (lane === "m2-tenancy-people") {
    /*
     * M2 lane `m2-tenancy-people` (tickets 46 and 61): all 24 of the ticket's read routes are mounted.
     *
     * admin: src/routes/admin/index.ts:100-108 then :158, :165-177 and :256 - (authenticate: harness),
     * requireWritableCompany, authorize(ADMIN), then the mounts in that file's own order, each with the
     * requirePmForWrites that file puts in front of it (a pass-through for a GET, mounted so the chain
     * is the application's). The routers are imported whole; each registers exactly this lane's GETs
     * and its own writes (the comparator issues GETs only and enumerates GETs).
     *
     * STATUS-LITERAL SITES, MOUNTED AS-IS (review of PR #24, adopted): Tenant.Routes.ts (admin GET
     * /tenants, GET /tenants/:tenantId) and UnitAssignment.Routes.ts (GET /unit-assignments, admin and
     * manager) answer the Occupancy question with `LeaseStatus.ACTIVE` (TenantController.ts:70, :435;
     * UnitAssignmentController.ts:270, :433) where Occupancy is ACTIVE + RENEWED. That literal IS today's
     * behaviour and Phase 1 ports faithfully; the predicate is ticket 43's. The fixture holds no RENEWED
     * lease, so a pass here says nothing about the predicate.
     */
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/users", companyUsersRoutes);
    admin.use("/unit-assignments", requirePmForWrites("/unit-assignments"), unitAssignmentListRoutes);
    admin.use("/tenants/:tenantId/leases", requirePmForWrites("/tenants/:tenantId/leases"), leaseUnderTenantRoutes);
    admin.use("/tenants/:tenantId/documents", requirePmForWrites("/tenants/:tenantId/documents"), tenantDocumentsRoutes);
    admin.use("/tenants", requirePmForWrites("/tenants"), tenantRoutes);
    admin.use("/facilities", facilityCompanyRoutes);
    admin.use("/unit-types", unitTypeCompanyRoutes);
    admin.use("/persons", personRoutes);
    app.use("/api/v1/admin", admin);

    /*
     * manager: Manager.Routes.ts:59-62 then :68, :75, :79-80, :87-89 - the same routers, under the
     * manager scope, in that file's own order.
     *
     * MOUNTED UNDER THE OWNER'S RULING #25(a) (ticket 61): manager GET /users, /users/:userId,
     * /tenants, /tenants/:tenantId and /tenants/:tenantId/leases. THE OLD SYSTEM ITSELF ANSWERS 500
     * on them: Prisma 6.12's MongoDB connector fails any `OR` that combines `some` and `none` on one
     * relation ("The argument to $size must be an array, but was of type: missing", MongoDB 8.2.5),
     * and managerVisibleUsersWhere and managerTenantVisibleWhere / denyIfManagerTenantDenied
     * (utils/manager-scope.ts) are exactly that shape. PostgreSQL answers them. Ticket 46 left them
     * unmounted pending a product decision; the owner ruled (a) on issue #25: PostgreSQL keeps
     * working, and the 500-vs-200 is a DECLARED, REVIEWED difference
     * (scripts/m2/expected-differences-tenancy-people.json, needsReviewer). Evidence of which
     * principals 500: docs/docs/findings/M2-tenancy-people-1201/mongo-500-evidence/probe-application-filters.txt.
     */
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/users", companyUsersRoutes);
    manager.use("/unit-assignments", unitAssignmentListRoutes);
    manager.use("/tenants/:tenantId/leases", leaseUnderTenantRoutes);
    manager.use("/tenants/:tenantId/documents", tenantDocumentsRoutes);
    manager.use("/tenants", tenantRoutes);
    manager.use("/facilities", facilityCompanyRoutes);
    manager.use("/unit-types", unitTypeCompanyRoutes);
    app.use("/api/v1/manager", manager);
    return;
  }

  if (lane === "m2-utility-billing") {
    /*
     * M2 lane `m2-utility-billing` (ticket 47): the 15 read routes of utility/bills,
     * admin/utility-companies, admin/bulk-utility-bills, tenant/utility-bills, utility/dashboard
     * and utility/property.
     *
     * admin: src/routes/admin/index.ts:100-104 then :233-235 - (authenticate: harness), then
     * requireWritableCompany, authorize(ADMIN), and the two utility mounts with NO requirePmForWrites
     * (admin/index.ts:129: "the utility area, not pm"). Both routers are imported WHOLE: between them
     * they register exactly this lane's 7 admin GETs and no other GET. Their write registrations are
     * mounted too; the comparator issues GETs only and enumerates GETs.
     */
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/utility-companies", utilityCompanyRoutes);
    admin.use("/bulk-utility-bills", bulkUtilityBillRoutes);
    app.use("/api/v1/admin", admin);

    /*
     * utility: routes/utility/index.ts:41-43 then its own registrations - requireWritableCompany,
     * checkRole([UTILITY_ADMIN]), and the six reads of this lane in that file's own order. BUILT HERE
     * as m2-core-manager built the utility portal: the APPLICATION'S OWN HANDLER FUNCTIONS, by import,
     * at THE APPLICATION'S OWN PATHS. What is harness is the subset.
     */
    const utility = Router();
    utility.use(requireWritableCompany);
    utility.use(checkRole([UserRole.UTILITY_ADMIN]));
    utility.get("/dashboard", getUtilityDashboard);
    utility.get("/property/buildings", listPropertyBuildings);
    utility.get("/bills", listUtilityBills);
    utility.get("/bills/:billId", getUtilityBill);
    utility.get("/bills/:billId/send-context", getUtilityBillSendContextHandler);
    utility.get("/bills/:billId/reminder-context", getUtilityBillReminderContextHandler);
    app.use("/api/v1/utility", utility);

    // tenant: TenantPortal.Routes.ts:27-29 then :37-38 - the two utility-bill reads, built as m2-leases built its four.
    const tenant = Router();
    tenant.use(requireWritableCompany);
    tenant.use(checkRole([UserRole.TENANT]));
    tenant.get("/utility-bills", listTenantUtilityBills);
    tenant.get("/utility-bills/:billId", getTenantUtilityBill);
    app.use("/api/v1/tenant", tenant);
    return;
  }

  if (lane === "m2-owner-tenant-financials") {
    /*
     * M2 lane `m2-owner-tenant-financials` (ticket 48): the 11 read routes of tenant/invoices,
     * tenant/payments, property-owner/owner-invoices, property-owner/owner-invoice-payments,
     * property-owner/financials, property-owner/pdf-context and manager/financials.
     *
     * All three portals are BUILT HERE as m2-core-manager and m2-leases built them: the APPLICATION'S
     * OWN HANDLER FUNCTIONS, by import, at THE APPLICATION'S OWN PATHS, behind the portal's own
     * middleware in its own order ((authenticate: harness), requireWritableCompany, checkRole, and for
     * the manager requireManagerScope). What is harness is the subset. Only GETs are registered.
     */
    // tenant: TenantPortal.Routes.ts:27-29 then :39-46, in that file's registration order.
    const tenant = Router();
    tenant.use(requireWritableCompany);
    tenant.use(checkRole([UserRole.TENANT]));
    tenant.get("/invoices", listTenantInvoices);
    tenant.get("/payments", listTenantPayments);
    tenant.get("/invoices/:invoiceId", getTenantInvoice);
    tenant.get("/invoices/:invoiceId/waafi-status/:referenceId", getTenantWaafiPaymentStatus);
    app.use("/api/v1/tenant", tenant);

    // property-owner: PropertyOwner.Routes.ts:24-26 then :29 and :37-41, in that file's order.
    const propertyOwner = Router();
    propertyOwner.use(requireWritableCompany);
    propertyOwner.use(checkRole([UserRole.PROPERTY_OWNER]));
    propertyOwner.get("/financials", getPropertyOwnerFinancialsOverview);
    propertyOwner.get("/owner-invoices", listMyOwnerInvoices);
    propertyOwner.get("/owner-invoices/:ownerInvoiceId", getMyOwnerInvoice);
    propertyOwner.get("/owner-invoice-payments", listMyOwnerInvoicePayments);
    propertyOwner.get("/owner-invoice-payments/:paymentId", getMyOwnerInvoicePayment);
    propertyOwner.get("/pdf-context", getOwnerPortalPdfContext);
    app.use("/api/v1/property-owner", propertyOwner);

    // manager: Manager.Routes.ts:59-62 then :66.
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.get("/financials", getManagerFinancialsOverview);
    app.use("/api/v1/manager", manager);
    return;
  }

  if (lane === "m2-global-platform") {
    /*
     * M2 lane `m2-global-platform` (ticket 49): the 25 read routes of global/plans, global/payments,
     * global/dashboard, global/promo-codes, global/reports, global/selling, global/user, global/alarms,
     * global/entitlements, admin/alarms, admin/dashboard, admin/module-access and the manager, tenant
     * and property-owner dashboards.
     *
     * The APPLICATION'S OWN ROUTERS are imported whole where they do not call the real `authenticate`
     * themselves (alarmRoutes, report/Report.Routes, plansRoutes, overridesRoutes, paymentsRoutes,
     * promoCodesRoutes, entitlementRoutes, admin Alarm.Routes, ModuleAccess.Routes); their write
     * registrations are mounted too and the comparator issues and enumerates GETs only. The two
     * dashboard routers that DO call `authenticate` on their own router (global dashboardRoutes.ts,
     * admin DashboardRoutes.ts) are BUILT HERE as m2-settings built settingsRoutes: the application's
     * own handlers, at their own paths, behind their own checkRole. The persona portals are built as
     * m2-owner-tenant-financials built them: the one /dashboard handler behind the portal's own
     * middleware in its own order. Not mounted: /global/company/*, /global/companies (billingRoutes),
     * /global/settings*, /global/audit-logs, /global/notifications - not this lane's routes.
     */
    // src/index.ts:53 - the application registers the books' module ports at startup, before any
    // route; GET /global/dashboard/platform reads the job-failures port and 500s without it. Registered
    // here, inside this lane only, so no other lane's harness changes. Idempotent (books-module-ports.ts).
    registerBooksModulePorts();

    // routes/global/index.ts: authenticate (harness), authorize(GLOBAL_ADMIN), then this lane's
    // registrations in that file's own order.
    const global = Router();
    global.use(authorize(UserRole.GLOBAL_ADMIN));
    global.get("/user/get", getAllUsers);
    global.get("/user/get-by-id/:id", getUserById);
    // dashboardRoutes.ts:10-21 - its own authenticate (harness), then checkRole(["GLOBAL_ADMIN"]).
    const globalDashboard = Router();
    globalDashboard.use(checkRole(["GLOBAL_ADMIN"]));
    globalDashboard.get("/overview", getGlobalDashboardOverview);
    globalDashboard.get("/platform", getPlatformDashboard);
    global.use("/dashboard", globalDashboard);
    global.use("/alarms", platformAlarmRoutes);
    global.use("/reports", globalReportRoutes);
    global.use("/plans", plansRoutes);
    global.use("/selling", overridesRoutes);
    global.use("/payments", paymentsRoutes);
    global.use("/promo-codes", promoCodesRoutes);
    global.use("/entitlements", globalEntitlementRoutes);
    app.use("/api/v1/global", global);

    // routes/admin/index.ts:98-104 - authenticate (harness), requireWritableCompany, authorize(ADMIN);
    // then :107 /dashboard, :240 /alarms, :252 /module-access.
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    // admin/dashboard/DashboardRoutes.ts - its own authenticate (harness), then checkRole([ADMIN]).
    const adminDashboard = Router();
    adminDashboard.use(checkRole([UserRole.ADMIN]));
    adminDashboard.get("/", getAdminPropertyDashboard);
    admin.use("/dashboard", adminDashboard);
    admin.use("/alarms", companyAlarmRoutes);
    admin.use("/module-access", moduleAccessRoutes);
    app.use("/api/v1/admin", admin);

    // manager: Manager.Routes.ts:59-62 then :64.
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.get("/dashboard", getManagerDashboard);
    app.use("/api/v1/manager", manager);

    // tenant: TenantPortal.Routes.ts:27-29 then :31.
    const tenant = Router();
    tenant.use(requireWritableCompany);
    tenant.use(checkRole([UserRole.TENANT]));
    tenant.get("/dashboard", getTenantDashboard);
    app.use("/api/v1/tenant", tenant);

    // property-owner: PropertyOwner.Routes.ts:24-26 then :28.
    const propertyOwner = Router();
    propertyOwner.use(requireWritableCompany);
    propertyOwner.use(checkRole([UserRole.PROPERTY_OWNER]));
    propertyOwner.get("/dashboard", getPropertyOwnerDashboard);
    app.use("/api/v1/property-owner", propertyOwner);
    return;
  }

  if (lane === "m2-messaging-webhooks") {
    /*
     * M2 lane `m2-messaging-webhooks` (ticket 50): the 19 read routes of admin/sms, manager/sms,
     * admin/communication, manager/communication, admin/messages, global/notifications,
     * admin/automation and the three public webhooks. The APPLICATION'S OWN ROUTERS, imported whole
     * where they do not call the real `authenticate` themselves, behind each portal's own middleware
     * in its own order; `authenticate` is the harness header middleware as in every lane.
     */
    // admin: routes/admin/index.ts:101-104 (requireWritableCompany, authorize(ADMIN)), then :179-181, :242.
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/sms", smsAdminRoutes);
    admin.use("/messages", outboundMessageRoutes);
    admin.use("/communication", communicationAdminRoutes);
    admin.use("/automation", automationRoutes);
    app.use("/api/v1/admin", admin);

    // manager: Manager.Routes.ts:59-62 then :65 and :92.
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.get("/communication", getManagerCommunication);
    manager.use("/sms", smsManagerRoutes);
    app.use("/api/v1/manager", manager);

    // global: routes/global/index.ts:52 authorize(GLOBAL_ADMIN), then :87 /notifications, whose own
    // router adds (authenticate: harness) and checkRole(["GLOBAL_ADMIN"]) (notificationRoutes.ts:29-31).
    const global = Router();
    global.use(authorize(UserRole.GLOBAL_ADMIN));
    const notifications = Router();
    notifications.use(checkRole(["GLOBAL_ADMIN"]));
    notifications.get("/messages", handlerOf(notificationRoutes, "/messages", "get") as never);
    notifications.get("/messages/:threadId", handlerOf(notificationRoutes, "/messages/:threadId", "get") as never);
    global.use("/notifications", notifications);
    app.use("/api/v1/global", global);

    // public webhooks: src/index.ts:264-266, in that order, no authentication.
    app.use("/api/v1/webhooks/hormuud", hormuudWebhookRoutes);
    app.use("/api/v1/webhooks/waafipay", waafipayWebhookRoutes);
    app.use("/api/v1/webhooks/waafipay/platform", waafipayPlatformWebhookRoutes);
    return;
  }

  if (lane === "m2-maintenance-suppliers") {
    /*
     * M2 lane `m2-maintenance-suppliers` (ticket 51): the 16 read routes of maintenance-requests
     * (admin, manager, tenant, property-owner), supplier-accounts, suppliers (admin, manager),
     * reservations and the PM building attachments.
     *
     * admin: src/routes/admin/index.ts:100-104 - (authenticate: harness), requireWritableCompany,
     * authorize(ADMIN) - then the five mounts in that file's own order (:174 reservations, :178
     * maintenance-requests, :193 pm/buildings/:buildingId, :220 suppliers, :237 supplier-accounts), each
     * behind its own requirePmForWrites exactly where index.ts puts one (a pass-through for a GET). The
     * routers are imported whole, so their WRITE registrations are mounted too; the comparator issues
     * GETs only.
     */
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/reservations", requirePmForWrites("/reservations"), reservationRoutes);
    admin.use("/maintenance-requests", requirePmForWrites("/maintenance-requests"), maintenanceCompanyRoutes);
    admin.use("/pm/buildings/:buildingId", requirePmForWrites("/pm/buildings/:buildingId"), pmBuildingAttachmentRoutes);
    admin.use("/suppliers", supplierRoutes);
    admin.use("/supplier-accounts", supplierAccountRoutes);
    app.use("/api/v1/admin", admin);

    // manager: Manager.Routes.ts:59-62 then :90 and :105 - the same two routers, under the manager scope.
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/maintenance-requests", maintenanceCompanyRoutes);
    manager.use("/suppliers", supplierRoutes);
    app.use("/api/v1/manager", manager);

    // tenant: TenantPortal.Routes.ts:27-29 then :36 - the application's own handler at its own path.
    const tenant = Router();
    tenant.use(requireWritableCompany);
    tenant.use(checkRole([UserRole.TENANT]));
    tenant.get("/maintenance-requests", listTenantMaintenanceRequests);
    app.use("/api/v1/tenant", tenant);

    // property-owner: PropertyOwner.Routes.ts:24-26 then :32-33, in that file's order.
    const propertyOwner = Router();
    propertyOwner.use(requireWritableCompany);
    propertyOwner.use(checkRole([UserRole.PROPERTY_OWNER]));
    propertyOwner.get("/maintenance-requests", listPropertyOwnerMaintenanceRequests);
    propertyOwner.get("/maintenance-requests/:maintenanceId", getPropertyOwnerMaintenanceById);
    app.use("/api/v1/property-owner", propertyOwner);
    return;
  }

  if (lane === "m2-auth-audit") {
    /*
     * M2 lane `m2-auth-audit` (ticket 52): the 11 read routes of auth/check, auth/invitation,
     * auth/profile, auth/reservation-link, global/audit-logs and admin/audit-logs.
     *
     * auth: authRoutes.ts:99, :145, :148 and :153 register four GETs on a router that also holds
     * login, OTP, logout, refresh and the invitation accept - so it is BUILT HERE, as m2-core-manager
     * built the portals: the APPLICATION'S OWN HANDLER FUNCTIONS, by import, at THE APPLICATION'S OWN
     * PATHS. What is harness, declared:
     *   - `authenticate` (profile) and `optionalAuth` (check) are the JWT check, replaced by the
     *     header middleware exactly as `authenticate` is in every lane. So the unauthenticated arm of
     *     checkAuth (no req.user) is UNREACHED through the harness; it reads no database.
     *   - the three rate limiters (authLimiter, reservationLinkLimiter, profileLimiter) are NOT
     *     mounted. A limiter reads no database and would answer the same on both sides; mounted, it
     *     would make run 2's answers depend on how soon after run 1 it ran (10 per 15 minutes).
     * global: routes/global/index.ts:49 (authenticate: harness), :52 authorize(GLOBAL_ADMIN), then :84
     * auditRoutes.ts IMPORTED WHOLE (its DELETE /:id is mounted too; the comparator issues and
     * enumerates GETs only - the m2-settings precedent).
     * admin: routes/admin/index.ts:100 (authenticate: harness), :101 requireWritableCompany,
     * :104 authorize(ADMIN), then :238 Audit.Routes.ts imported whole (two GETs).
     */
    const auth = Router();
    auth.get("/invitation/:token", checkInvitation);
    auth.get("/reservation-link/:token", viewReservationLink);
    auth.get("/profile", getProfile);
    auth.get("/check", checkAuth);
    app.use("/api/v1/auth", auth);

    const global = Router();
    global.use(authorize(UserRole.GLOBAL_ADMIN));
    global.use("/audit-logs", globalAuditRoutes);
    app.use("/api/v1/global", global);

    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/audit-logs", adminAuditRoutes);
    app.use("/api/v1/admin", admin);
    return;
  }

  if (lane === "m2-accounting") {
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

  if (lane === "m2-core-admin") {
    /*
     * M2 lane `m2-core-admin`, PORTED BY TICKET 66 from origin/m2-core-admin-retake-0735 (6002c6a3),
     * where it was `mountCoreAdmin` in serve-aggregate.ts (selected by HARNESS_MOUNTS, before this
     * file existed). The same routers at the same paths in the same order, by import rather than by
     * that function's `require` - nothing else. Like that function it mounts each router DIRECTLY on
     * the app, with no portal-level middleware (only `authenticate` is replaced, by the header
     * middleware every lane uses), which is what the lane's 34-of-34 PASS was taken against.
     * Paths re-read on main at ticket 66: routes/admin/index.ts:148-219 and routes/global/index.ts:56-67.
     */
    app.use("/api/v1/admin/units/:unitId/leases", requirePmForWrites("/units/:unitId/leases"), leaseUnderUnitRoutes);
    app.use("/api/v1/admin/units/:unitId/reservations", requirePmForWrites("/units/:unitId/reservations"), reservationUnderUnitRoutes);
    app.use("/api/v1/admin/units/:unitId/ownerships", ownershipUnderUnitRoutes);
    app.use("/api/v1/admin/units/:unitId/history", unitHistoryRoutes);
    app.use("/api/v1/admin/units/:unitId/assignment", requirePmForWrites("/units/:unitId/assignment"), unitAssignmentRoutes);
    app.use("/api/v1/admin/units/:unitId/fee-settings", requirePmForWrites("/units/:unitId/fee-settings"), unitFeeSettingsRoutes);
    app.use("/api/v1/admin/units", unitCompanyRoutes);

    app.use("/api/v1/admin/owners", ownerRoutes);
    app.use("/api/v1/admin/units-of-measure", unitsOfMeasureRoutes);

    app.use("/api/v1/admin/buildings/:buildingId/businesses", buildingBusinessesRoutes);
    app.use("/api/v1/admin/buildings", buildingCoreRoutes);
    app.use("/api/v1/admin/buildings/:buildingId/units", buildingUnitsRoutes);
    app.use(
      "/api/v1/admin/buildings/:buildingId/maintenance-requests",
      requirePmForWrites("/buildings/:buildingId/maintenance-requests"),
      buildingMaintenanceRoutes,
    );

    app.use("/api/v1/global/companies", globalBillingRoutes);

    const globalCompany = Router();
    globalCompany.get("/company/timezones", getCompanyTimeZoneOptions); // global/index.ts:56
    globalCompany.get("/company/get", coreAdminCompanyController.getAllCompanies); // :57
    globalCompany.get("/company/get-by-id/:id", coreAdminCompanyController.getCompanyById); // :58
    globalCompany.get("/company/report/:id", coreAdminCompanyController.getCompanyReport); // :64
    globalCompany.get("/company/analytics/:id", coreAdminCompanyController.getCompanyAnalytics); // :65
    globalCompany.get("/company/analytics", coreAdminCompanyController.getAllCompaniesAnalytics); // :66
    globalCompany.get("/company/branches/:id", coreAdminCompanyController.getCompanyBranches); // :67
    app.use("/api/v1/global", globalCompany);
    return;
  }

  if (lane === "m2-financial-admin") {
    /*
     * M2 lane `m2-financial-admin`, PORTED BY TICKET 66 from origin/m2-financial-admin-hygiene-1126
     * (43cb50c4), unchanged: the 28 read routes of admin/financial, the application's own routers
     * imported whole, at routes/admin/index.ts:224-225 (re-read on main), behind requireWritableCompany
     * and authorize(ADMIN). Their write registrations are mounted too; the comparator issues GETs only.
     */
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/financial/owner-payments", ownerPaymentsRouter); // admin/index.ts:224
    admin.use("/financial", financialRoutes); // admin/index.ts:225
    app.use("/api/v1/admin", admin);
    return;
  }

  if (lane === "m2-financial-manager") {
    /*
     * M2 lane `m2-financial-manager`, PORTED BY TICKET 66 from origin/m2-financial-manager-retake-0818
     * (d76831b1), unchanged: the same two routers under the manager portal, Manager.Routes.ts:107-108
     * (re-read on main), behind requireWritableCompany, checkRole([MANAGER]) and requireManagerScope.
     */
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/financial/owner-payments", ownerPaymentsRouter);
    manager.use("/financial", financialRoutes);
    app.use("/api/v1/manager", manager);
    return;
  }

  if (lane === "m2-admin-reports") {
    /*
     * M2 lane `m2-admin-reports`, PORTED BY TICKET 66 from origin/m2-reports-admin (a4585f77),
     * unchanged: Report.Routes.ts (23 GETs and nothing else) imported whole at routes/admin/index.ts:241,
     * behind requireWritableCompany and authorize(ADMIN), with registerBooksModulePorts() as src/index.ts
     * calls it (the reports closure reaches books.service.ts). The branch's coverage-plant hook
     * (`mountedReportRoutes`) is NOT ported: ticket 66 runs retakes, not plants.
     */
    registerBooksModulePorts();
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    // TICKET 66 follow-up: GET /communication/sms-by-building is mounted again - OWNER-RULED #32 (a) (scripts/owner-ruled-differences.json); its 500-vs-200 is declared, needsReviewer.
    admin.use("/reports", reportRoutes); // admin/index.ts:241
    app.use("/api/v1/admin", admin);
    return;
  }

  if (lane === "m2-reports-manager") {
    /*
     * M2 lane `m2-reports-manager`, PORTED BY TICKET 66 from origin/m2-reports-manager (1653688e),
     * unchanged: the same Report.Routes.ts under the manager portal's own chain.
     */
    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    // TICKET 66 follow-up: GET /communication/sms-by-building is mounted again - OWNER-RULED #32 (a) (scripts/owner-ruled-differences.json); its 500-vs-200 is declared, needsReviewer.
    manager.use("/reports", reportRoutes);
    app.use("/api/v1/manager", manager);
    return;
  }

  if (lane === "m2-hrm-branches") {
    /*
     * M2 lane `m2-hrm-branches`, PORTED BY TICKET 66 from origin/m2-hrm-branches (dd2d600b),
     * unchanged: admin/branches (with its users, reports, units and maintenance-requests children) and
     * admin/hrm, at routes/admin/index.ts:204-210 and :226 (re-read on main), behind
     * requireWritableCompany and authorize(ADMIN), with registerBooksModulePorts().
     */
    registerBooksModulePorts();
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/branches/:branchId/users", branchUserRoutes); // admin/index.ts:204
    admin.use("/branches/:branchId/reports", branchReportRoutes); // admin/index.ts:205
    admin.use("/branches/:branchId/units", buildingUnitsRoutes); // admin/index.ts:206
    admin.use(
      "/branches/:branchId/maintenance-requests",
      requirePmForWrites("/branches/:branchId/maintenance-requests"),
      buildingMaintenanceRoutes,
    ); // admin/index.ts:207
    admin.use("/branches", branchRoutes); // admin/index.ts:210
    admin.use("/hrm", hrmRoutes); // admin/index.ts:226
    app.use("/api/v1/admin", admin);
    return;
  }

  if (lane === "m2-pos") {
    /*
     * M2 lane `m2-pos`, PORTED BY TICKET 66 from origin/m2-pos (6627d3de), unchanged: Pos.Routes.ts
     * under the admin portal (routes/admin/index.ts:222) and the manager portal (Manager.Routes.ts, the
     * same router instance), each in its own chain, with registerBooksModulePorts().
     */
    registerBooksModulePorts();
    const admin = Router();
    admin.use(requireWritableCompany);
    admin.use(authorize(UserRole.ADMIN));
    admin.use("/pos", posRoutes); // routes/admin/index.ts:222
    app.use("/api/v1/admin", admin);

    const manager = Router();
    manager.use(requireWritableCompany);
    manager.use(checkRole([UserRole.MANAGER]));
    manager.use(requireManagerScope);
    manager.use("/pos", posRoutes); // Manager.Routes.ts
    app.use("/api/v1/manager", manager);
    return;
  }

  throw new Error(`unknown harness lane ${JSON.stringify(lane)}; the lanes are ${LANES.join(", ")}`);
}
