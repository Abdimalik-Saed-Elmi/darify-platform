import { Router } from "express";

import { authenticate, authorize } from "../../middlewares/auth";
import { requireWritableCompany } from "../../middlewares/company-access";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { UserRole } from "@prisma/client";

// Import the route modules
import companyUsersRoutes from "./user/CompanyUsers.Routes";
import dashboardRoutes from "./dashboard/DashboardRoutes";
import branchUserRoutes from "./branch/BranchUsers.Routes";
import ownerRoutes from "./owner/Owner.Routes";
import { ownerPaymentsRouter } from "./owner/UnitAssignment.Routes";
import expenseRoutes from "./expense/Expense.Routes";
import supplierAccountRoutes from "./supplier/SupplierAccount.Routes";
import posRoutes from "./pos/Pos.Routes";
import settingsRoutes from "./setting";
import auditRoutes from "./audit/Audit.Routes";
import reportRoutes from "./report/Report.Routes";
import automationRoutes from "./automation/Automation.Routes";

// ----- brief 14 D -----
import reservationRoutes from "./lease/Reservation.Routes";
// ----- end brief 14 D -----
import leaseRoutes from "./lease/Lease.Routes";
import {
  leaseTenantsUnderLeaseRouter,
  leaseTenantsByIdRouter,
} from "./lease/LeaseTenant.Routes";
import leaseDocumentsRoutes from "./lease/LeaseDocuments.Routes";
import {
  rentScheduleUnderLeaseRouter,
  rentScheduleByIdRouter,
} from "./rent/RentSchedule.Routes";

import chatRoutes from "./chat/Chat.Routes";
import smsAdminRoutes from "./sms/SmsAdmin.Routes";
import communicationAdminRoutes from "./communication/CommunicationAdmin.Routes";
import outboundMessageRoutes from "./message/OutboundMessage.Routes";
import financialRoutes from "./financial/Financial.Routes";
import hrmRoutes from "./hrm/Hrm.Routes";
import utilityCompanyRoutes from "./utility/UtilityCompany.Routes";
import bulkUtilityBillRoutes from "./utility/BulkUtilityBill.Routes";
import accountingRoutes from "./accounting/Accounting.Routes";
import salesRoutes from "./sales/Sales.Routes";
import associationRoutes from "./association/Association.Routes";
import assocLevyRoutes from "./assoc/Levy.Routes";
// ----- brief 8 section E -----
import associationStatementRoutes from "./association/AssociationStatement.Routes";
// ----- brief 8 section D -----
import levyPaymentRoutes from "./assoc/LevyPayment.Routes";
import salesDealRoutes from "./sales/Deal.Routes";
// ----- brief 8 section H -----
import salesTitleRoutes from "./sales/Title.Routes";
// ----- brief 9 SW -----
import moduleAccessRoutes from "./module-access/ModuleAccess.Routes";
// ----- end brief 9 SW -----
// ----- brief 16 PA -----
// The owner's ruling B (14 November 2026): this Company's alarms, and marking one seen.
import alarmRoutes from "./alarm/Alarm.Routes";
// ----- end brief 16 PA -----


const adminRoutes = Router();

// Apply authentication middleware to all routes
adminRoutes.use(authenticate);
adminRoutes.use(requireWritableCompany);

// Apply authorization - only ADMIN can access these routes
adminRoutes.use(authorize(UserRole.ADMIN));

// Mount sub-routes
adminRoutes.use("/dashboard", dashboardRoutes);
adminRoutes.use("/users", companyUsersRoutes);

// Units (company-wide read) + ownership — mount specific paths before generic `/units`
/* ==========================================================================================
 * THE PROPERTY MANAGEMENT WRITE GATE (the owner, 16 November 2026, 20:30, ruling 2: "Buy it.")
 *
 * `requirePmForWrites` lets every GET through and asks ONE question of a write: does this Company
 * hold Property Management? See src/platform/access/pm-write-gate.ts for why it asks layer 1
 * alone and not the four layers `requireModule` asks - putting pm behind layers 0 and 2, which are
 * unset for pm on every deployment and for every user, would refuse every PM write everywhere on the
 * first request after the deploy.
 *
 * WHICH MOUNTS, AND WHY NOT THE ONES THE ESTIMATE NAMED. The 22 hours were costed against a prefix
 * list I wrote by hand. Reviewing it route by route - the seven hours he refused to let me cut -
 * against src/architecture/area-register.ts, which is the architecture's own ADR-backed record of
 * which area owns which model, found that the list called EIGHT mounts Property Management's that
 * the register does not:
 *
 *   /buildings /units /unit-types /facilities /ownerships   Building, Unit, UnitType, Facility and
 *                                                           Ownership are all CORE models;
 *   /owners                                                 writes User, which is platform's;
 *   /utility-companies /bulk-utility-bills                  the utility area, not pm.
 *
 * His own ruling 1 of this evening is the reasoning, applied to more than the mount he was asked
 * about: "a branch groups buildings, and buildings belong to all three businesses... if a module
 * cannot be used without it, it is not that module's." An association-only company has buildings,
 * units, unit types, facilities and ownerships. Gating their writes on pm would have taken five
 * screens from a company that paid for them - which is the exact failure he said the review exists
 * to catch.
 *
 * /branches is ungated by his ruling 1, in words: "Leave all 16 writes ungated."
 *
 * /financial is NOT gated here and is the one piece of this cut still open: its 35 writes mix pm's
 * Invoice, FinancialPayment and UtilityCharge with books' Account, BankDeposit and PaymentMethod, so
 * a mount-level gate would stop an association-only company recording its own bank deposit. It needs
 * the gate at route level inside the router, and that is named in TO-OWNER rather than guessed at.
 *
 * pm-write-gate-proof.test.ts walks the real router and asserts both halves: every mount below is
 * gated, and no core-owned route is.
 * ========================================================================================== */
// ADR-060: every route under /units/:unitId is served by NestJS - /leases and /reservations (behind the same pm write gate),
// /ownerships, /history, /assignment and /fee-settings - and so is /unit-assignments (src/routes/nest/binders/property.ts).
// brief 8 section I: the sale -> pm/assoc handover, and the Unit's history across the three lines
// #207 (P3 M05): /units/:unitId/handover is served by NestJS (src/routes/nest/binders/ownership.ts), behind the same Module switch.
// #207 (P3 M05): /units/:unitId/owners/bootstrap is served by NestJS, every route of it; so are POST /units/:unitId/ownerships,
// PUT /units/:unitId/assignment and PUT /units/:unitId/fee-settings (behind the same pm write gate).
// #207 (P3 M05): /ownerships (PUT and DELETE /:ownershipId) is served by NestJS, every route of it; so is POST
// /owners/:ownerId/ownerships/bulk.
adminRoutes.use("/owners", ownerRoutes);
// ----- brief 8 section E ----- association owner statements and the three-way reconciliation
adminRoutes.use("/associations", associationStatementRoutes);

// Tenants + leases + rent (specific paths before `/leases` and `/tenants`)
// ADR-060: /tenants/:tenantId/leases is served by NestJS (src/business/pm/leases), behind the same pm write gate.
// #203: /tenants/:tenantId/documents is served by NestJS (src/routes/nest/binders/tenants.ts), behind this pm write gate.
adminRoutes.use("/leases/:leaseId/lease-tenants", requirePmForWrites("/leases/:leaseId/lease-tenants"), leaseTenantsUnderLeaseRouter);
adminRoutes.use("/leases/:leaseId/schedules", requirePmForWrites("/leases/:leaseId/schedules"), rentScheduleUnderLeaseRouter);
adminRoutes.use("/leases/:leaseId/documents", requirePmForWrites("/leases/:leaseId/documents"), leaseDocumentsRoutes);
adminRoutes.use("/lease-tenants", requirePmForWrites("/lease-tenants"), leaseTenantsByIdRouter);
adminRoutes.use("/rent-schedules", requirePmForWrites("/rent-schedules"), rentScheduleByIdRouter);
adminRoutes.use("/leases", requirePmForWrites("/leases"), leaseRoutes);
// brief 14 D
adminRoutes.use("/reservations", requirePmForWrites("/reservations"), reservationRoutes);
// #203: /tenants is served by NestJS (src/routes/nest/binders/tenants.ts), every route of it, behind requirePmForWrites("/tenants").
// #104: /facilities is served by NestJS (src/routes/nest/ported-routes.ts), every route of it.
// #105: /unit-types is served by NestJS (src/routes/nest/ported-routes.ts), every route of it.
// #163: /maintenance-requests is served by NestJS (src/routes/nest/ported-routes.ts), every route of it, behind
// the same requirePmForWrites("/maintenance-requests").
adminRoutes.use("/sms", smsAdminRoutes);
adminRoutes.use("/messages", outboundMessageRoutes);
adminRoutes.use("/communication", communicationAdminRoutes);
// #108: /units (UnitCompany.Routes.ts) is served by NestJS (src/routes/nest/ported-routes.ts), every route of it.

// Association Management (brief 8 B), behind its Module switch (requireModule in the router).
adminRoutes.use("/associations", associationRoutes);

// ----- brief 16 PA -----
// ADR-060: /buildings/:buildingId/businesses and every route of /pm/buildings/:buildingId (behind the same pm write gate)
// are served by NestJS (src/routes/nest/binders/property.ts, business-doors.ts).
// ----- end brief 16 PA -----

// Building module (canonical): every route of /buildings is served by NestJS (src/business/core/building).
// #108: /buildings/:buildingId/units is served by NestJS, every route of it.
// #163: /buildings/:buildingId/maintenance-requests is served by NestJS, every route of it, behind the same pm write gate.

// Branch management routes (legacy alias → same handlers / nested resources)
adminRoutes.use("/branches/:branchId/users", branchUserRoutes);
// ADR-060: every read of a Building under this name (/branches, /:branchId, /report, /reports, /reports/summary) is served by NestJS.
// #108: /branches/:branchId/units (the legacy alias) is served by NestJS, every route of it.
// #163: /branches/:branchId/maintenance-requests (the legacy alias) is served by NestJS, every route of it, behind the same pm write gate.

// Company settings routes (admin only) - now with modular structure
adminRoutes.use("/settings", settingsRoutes);
adminRoutes.use("/chat", chatRoutes);
// Expenses & expense categories (company-wide)
adminRoutes.use("/expenses", requirePmForWrites("/expenses"), expenseRoutes);
// ADR-060: /inventory/items is served by NestJS, every route of it (src/business/stock/inventory).
// #189: /units-of-measure and /suppliers are served by NestJS, every route of them (src/business/stock/reference-lists);
// so are /inventory/categories and /pos/products/categories.
// POS / Sales Terminal
adminRoutes.use("/pos", posRoutes);
// Financial module (accounts, invoices, payments, deposits)
adminRoutes.use("/financial/owner-payments", ownerPaymentsRouter);
adminRoutes.use("/financial", financialRoutes);
adminRoutes.use("/hrm", hrmRoutes);
// The books (Chart of Accounts, Manual Journals, Books Start Date) — admins only
adminRoutes.use("/accounting", accountingRoutes);
// Association Management (brief 8 section C), behind the assoc module switch.
adminRoutes.use("/assoc", assocLevyRoutes);
// ----- brief 8 section D -----
adminRoutes.use("/associations/:associationId", levyPaymentRoutes);
adminRoutes.use("/utility-companies", utilityCompanyRoutes);
// Bulk Utility Bills (in-house Utility Providers): owed to Suppliers, paid from Cash & Bank
adminRoutes.use("/bulk-utility-bills", bulkUtilityBillRoutes);
// Supplier accounts: Supplier Bills, payments and profiles (Owed to Suppliers)
adminRoutes.use("/supplier-accounts", supplierAccountRoutes);
adminRoutes.use("/audit-logs", auditRoutes);
// ----- the owner's ruling B ----- the alarm store the books write and nobody read
adminRoutes.use("/alarms", alarmRoutes);
adminRoutes.use("/reports", reportRoutes);
adminRoutes.use("/automation", automationRoutes);
// Real Estate sales (brief 8 F), behind the sales module switch (Sales.Routes.ts)
adminRoutes.use("/sales", salesRoutes);
// Real Estate: sale Deals (brief 8 G), behind the sales module switch
adminRoutes.use("/sales/deals", salesDealRoutes);
// ----- brief 8 section H -----
// Title evidence and double-sale holds, behind the sales module switch (requireModule in the router).
adminRoutes.use("/sales/title", salesTitleRoutes);
// ----- brief 9 SW -----
// Layer 2: the Company administrator grants Modules to its own users, within its Entitlement.
adminRoutes.use("/module-access", moduleAccessRoutes);
// ----- end brief 9 SW -----
// ----- brief 15 B -----
// Every route of /persons is served by NestJS: search, record and read one (#106, src/business/core/person), and "give this
// Person an owner login" (ADR-060, src/platform/owner-login).
// ----- end brief 15 B -----

export default adminRoutes;
