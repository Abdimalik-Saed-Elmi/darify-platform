import { Router } from "express";

import { authenticate, authorize } from "../../middlewares/auth";
import { requireWritableCompany } from "../../middlewares/company-access";
import { UserRole } from "@prisma/client";

// Import the route modules
import companyUsersRoutes from "./user/CompanyUsers.Routes";
import dashboardRoutes from "./dashboard/DashboardRoutes";
import branchRoutes from "./branch/Branch.Routes";
import branchUserRoutes from "./branch/BranchUsers.Routes";
import branchReportRoutes from "./branch/BranchReport.Routes";
import {
  buildingCoreRoutes,
  buildingMaintenanceRoutes,
  buildingUnitsRoutes,
} from "./building/Building.Routes";
import unitCompanyRoutes from "./unit/UnitCompany.Routes";
import ownershipUnderUnitRoutes from "./unit/OwnershipUnderUnit.Routes";
import ownershipByIdRoutes from "./unit/OwnershipById.Routes";
import { unitHandoverRoutes, unitHistoryRoutes } from "./unit/UnitHandover.Routes"; // brief 8 section I
import ownerRoutes from "./owner/Owner.Routes";
import ownerBootstrapRoutes from "./owner/OwnerBootstrap.Routes";
import unitAssignmentListRoutes from "./owner/UnitAssignment.Routes";
import {
  assignmentRouter as unitAssignmentRoutes,
  feeSettingsRouter as unitFeeSettingsRoutes,
} from "./owner/UnitOwnerExtras.Routes";
import { ownerPaymentsRouter } from "./owner/UnitAssignment.Routes";
import facilityCompanyRoutes from "./facility/FacilityCompany.Routes";
import unitTypeCompanyRoutes from "./unit-type/UnitTypeCompany.Routes";
import maintenanceCompanyRoutes from "./maintenance/MaintenanceCompany.Routes";
import expenseRoutes from "./expense/Expense.Routes";
import inventoryRoutes from "./inventory/Inventory.Routes";
import unitsOfMeasureRoutes from "./inventory/UnitsOfMeasure.Routes";
import supplierRoutes from "./supplier/Supplier.Routes";
import supplierAccountRoutes from "./supplier/SupplierAccount.Routes";
import posRoutes from "./pos/Pos.Routes";
import settingsRoutes from "./setting";
import auditRoutes from "./audit/Audit.Routes";
import reportRoutes from "./report/Report.Routes";
import automationRoutes from "./automation/Automation.Routes";

import tenantRoutes from "./tenant/Tenant.Routes";
import tenantDocumentsRoutes from "./tenant/TenantDocuments.Routes";
import leaseUnderUnitRoutes from "./lease/LeaseUnderUnit.Routes";
// ----- brief 14 D -----
import reservationUnderUnitRoutes from "./lease/ReservationUnderUnit.Routes";
import reservationRoutes from "./lease/Reservation.Routes";
// ----- end brief 14 D -----
import leaseUnderTenantRoutes from "./lease/LeaseUnderTenant.Routes";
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
// ----- brief 15 B -----
import personRoutes from "./person/Person.Routes";
// ----- end brief 15 B -----
// ----- brief 16 PA -----
import pmBuildingAttachmentRoutes from "./building/PmBuildingAttachment.Routes";
import buildingBusinessesRoutes from "./building/BuildingBusinesses.Routes";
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
adminRoutes.use("/units/:unitId/leases", leaseUnderUnitRoutes);
// brief 14 D: PM reservations of a Unit for a prospective tenant (round 10 D)
adminRoutes.use("/units/:unitId/reservations", reservationUnderUnitRoutes);
adminRoutes.use("/units/:unitId/ownerships", ownershipUnderUnitRoutes);
// brief 8 section I: the sale -> pm/assoc handover, and the Unit's history across the three lines
adminRoutes.use("/units/:unitId/handover", unitHandoverRoutes);
adminRoutes.use("/units/:unitId/history", unitHistoryRoutes);
adminRoutes.use("/units/:unitId/owners/bootstrap", ownerBootstrapRoutes);
adminRoutes.use("/units/:unitId/assignment", unitAssignmentRoutes);
adminRoutes.use("/units/:unitId/fee-settings", unitFeeSettingsRoutes);
adminRoutes.use("/unit-assignments", unitAssignmentListRoutes);
adminRoutes.use("/ownerships", ownershipByIdRoutes);
adminRoutes.use("/owners", ownerRoutes);
// ----- brief 8 section E ----- association owner statements and the three-way reconciliation
adminRoutes.use("/associations", associationStatementRoutes);

// Tenants + leases + rent (specific paths before `/leases` and `/tenants`)
adminRoutes.use("/tenants/:tenantId/leases", leaseUnderTenantRoutes);
adminRoutes.use("/tenants/:tenantId/documents", tenantDocumentsRoutes);
adminRoutes.use("/leases/:leaseId/lease-tenants", leaseTenantsUnderLeaseRouter);
adminRoutes.use("/leases/:leaseId/schedules", rentScheduleUnderLeaseRouter);
adminRoutes.use("/leases/:leaseId/documents", leaseDocumentsRoutes);
adminRoutes.use("/lease-tenants", leaseTenantsByIdRouter);
adminRoutes.use("/rent-schedules", rentScheduleByIdRouter);
adminRoutes.use("/leases", leaseRoutes);
// brief 14 D
adminRoutes.use("/reservations", reservationRoutes);
adminRoutes.use("/tenants", tenantRoutes);
adminRoutes.use("/facilities", facilityCompanyRoutes);
adminRoutes.use("/unit-types", unitTypeCompanyRoutes);
adminRoutes.use("/maintenance-requests", maintenanceCompanyRoutes);
adminRoutes.use("/sms", smsAdminRoutes);
adminRoutes.use("/messages", outboundMessageRoutes);
adminRoutes.use("/communication", communicationAdminRoutes);
adminRoutes.use("/units", unitCompanyRoutes);

// Association Management (brief 8 B), behind its Module switch (requireModule in the router).
adminRoutes.use("/associations", associationRoutes);

// ----- brief 16 PA -----
// The building page's "Businesses" read: the three businesses' periods, composed in the routes file.
// Not module-gated: a switched Module at use none is answered locked, with no periods.
adminRoutes.use("/buildings/:buildingId/businesses", buildingBusinessesRoutes);
// Property Management's building attachment (the dated period, and the bulk attach of its Units).
// PM has no module switch (ADR-027).
adminRoutes.use("/pm/buildings/:buildingId", pmBuildingAttachmentRoutes);
// ----- end brief 16 PA -----

// Building module (canonical)
adminRoutes.use("/buildings", buildingCoreRoutes);
adminRoutes.use("/buildings/:buildingId/units", buildingUnitsRoutes);
adminRoutes.use(
  "/buildings/:buildingId/maintenance-requests",
  buildingMaintenanceRoutes
);

// Branch management routes (legacy alias → same handlers / nested resources)
adminRoutes.use("/branches/:branchId/users", branchUserRoutes);
adminRoutes.use("/branches/:branchId/reports", branchReportRoutes);
adminRoutes.use("/branches/:branchId/units", buildingUnitsRoutes);
adminRoutes.use(
  "/branches/:branchId/maintenance-requests",
  buildingMaintenanceRoutes
);
adminRoutes.use("/branches", branchRoutes);

// Company settings routes (admin only) - now with modular structure
adminRoutes.use("/settings", settingsRoutes);
adminRoutes.use("/chat", chatRoutes);
// Expenses & expense categories (company-wide)
adminRoutes.use("/expenses", expenseRoutes);
// Inventory management (company-wide)
adminRoutes.use("/inventory", inventoryRoutes);
adminRoutes.use("/units-of-measure", unitsOfMeasureRoutes);
adminRoutes.use("/suppliers", supplierRoutes);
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
// The Company's Persons (search, record with no login) and "give this Person an owner login".
adminRoutes.use("/persons", personRoutes);
// ----- end brief 15 B -----

export default adminRoutes;
