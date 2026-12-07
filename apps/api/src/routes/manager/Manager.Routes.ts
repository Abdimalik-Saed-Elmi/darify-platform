import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { UserRole } from "@prisma/client";
import { requireManagerScope, requireManagerTenantVisible, requireManagerVisibleTenantIds } from "@/utils/manager-scope";
import {
  getManagerCommunication,
  getManagerDashboard,
} from "@/controller/manager/ManagerController";
import { getManagerFinancialsOverview } from "@/controller/manager/ManagerFinancialsController";

import companyUsersRoutes from "@/routes/admin/user/CompanyUsers.Routes";
import { managerBuildingCoreRoutes, buildingUnitsRoutes } from "@/routes/admin/building/Building.Routes";
import { buildingMaintenanceRoutes } from "@/routes/admin/building/BuildingMaintenance.Routes";
import unitCompanyRoutes from "@/routes/admin/unit/UnitCompany.Routes";
import ownershipUnderUnitRoutes from "@/routes/admin/unit/OwnershipUnderUnit.Routes";
import ownershipByIdRoutes from "@/routes/admin/unit/OwnershipById.Routes";
import ownerRoutes from "@/routes/admin/owner/Owner.Routes";
import ownerBootstrapRoutes from "@/routes/admin/owner/OwnerBootstrap.Routes";
import unitAssignmentListRoutes from "@/routes/admin/owner/UnitAssignment.Routes";
import {
  assignmentRouter as unitAssignmentRoutes,
  feeSettingsRouter as unitFeeSettingsRoutes,
} from "@/routes/admin/owner/UnitOwnerExtras.Routes";
import { ownerPaymentsRouter } from "@/routes/admin/owner/UnitAssignment.Routes";
import maintenanceCompanyRoutes from "@/routes/admin/maintenance/MaintenanceCompany.Routes";
import expenseRoutes from "@/routes/admin/expense/Expense.Routes";
import inventoryRoutes from "@/routes/admin/inventory/Inventory.Routes";
import unitsOfMeasureRoutes from "@/routes/admin/inventory/UnitsOfMeasure.Routes";
import supplierRoutes from "@/routes/admin/supplier/Supplier.Routes";
import posRoutes from "@/routes/admin/pos/Pos.Routes";
import reportRoutes from "@/routes/admin/report/Report.Routes";

import tenantRoutes from "@/routes/admin/tenant/Tenant.Routes";
import tenantDocumentsRoutes from "@/routes/admin/tenant/TenantDocuments.Routes";
import leaseUnderUnitRoutes from "@/routes/admin/lease/LeaseUnderUnit.Routes";
import leaseUnderTenantRoutes from "@/routes/admin/lease/LeaseUnderTenant.Routes";
import leaseRoutes from "@/routes/admin/lease/Lease.Routes";
import {
  leaseTenantsUnderLeaseRouter,
  leaseTenantsByIdRouter,
} from "@/routes/admin/lease/LeaseTenant.Routes";
import leaseDocumentsRoutes from "@/routes/admin/lease/LeaseDocuments.Routes";
import {
  rentScheduleUnderLeaseRouter,
  rentScheduleByIdRouter,
} from "@/routes/admin/rent/RentSchedule.Routes";
import financialRoutes from "@/routes/admin/financial/Financial.Routes";
import { smsManagerRoutes } from "@/routes/admin/sms/SmsAdmin.Routes";

const router = Router();

router.use(authenticate);
router.use(requireWritableCompany);
router.use(checkRole([UserRole.MANAGER]));
router.use(requireManagerScope);

router.get("/dashboard", getManagerDashboard);
router.get("/communication", getManagerCommunication);
router.get("/financials", getManagerFinancialsOverview);

router.use("/users", companyUsersRoutes);

router.use("/units/:unitId/leases", leaseUnderUnitRoutes);
router.use("/units/:unitId/ownerships", ownershipUnderUnitRoutes);
router.use("/units/:unitId/owners/bootstrap", ownerBootstrapRoutes);
router.use("/units/:unitId/assignment", unitAssignmentRoutes);
router.use("/units/:unitId/fee-settings", unitFeeSettingsRoutes);
router.use("/unit-assignments", unitAssignmentListRoutes);
router.use("/ownerships", ownershipByIdRoutes);
router.use("/owners", ownerRoutes);

router.use("/tenants/:tenantId/leases", leaseUnderTenantRoutes);
router.use("/tenants/:tenantId/documents", tenantDocumentsRoutes);
router.use("/leases/:leaseId/lease-tenants", leaseTenantsUnderLeaseRouter);
router.use("/leases/:leaseId/schedules", rentScheduleUnderLeaseRouter);
router.use("/leases/:leaseId/documents", leaseDocumentsRoutes);
router.use("/lease-tenants", leaseTenantsByIdRouter);
router.use("/rent-schedules", rentScheduleByIdRouter);
router.use("/leases", leaseRoutes);
router.use("/tenants", tenantRoutes);
// #104: /facilities is served by NestJS (src/routes/nest/ported-routes.ts), every route of it.
// #105: /unit-types is served by NestJS (src/routes/nest/ported-routes.ts), every route of it.
router.use("/maintenance-requests", maintenanceCompanyRoutes);
// Round 10 H2: the SMS section, read-only, scoped to the manager's Buildings.
router.use("/sms", smsManagerRoutes);
router.use("/units", unitCompanyRoutes);

router.use("/buildings", managerBuildingCoreRoutes);
router.use("/buildings/:buildingId/units", buildingUnitsRoutes);
router.use(
  "/buildings/:buildingId/maintenance-requests",
  buildingMaintenanceRoutes,
);

router.use("/expenses", expenseRoutes);
router.use("/inventory", inventoryRoutes);
router.use("/units-of-measure", unitsOfMeasureRoutes);
router.use("/suppliers", supplierRoutes);
// SECURITY #26 (owner's ruling, 6 Dec 2026): the POS routes that name one tenant refuse a tenant outside the
// manager's buildings. A route guard, not an in-handler call, because shop code may not import pm.
const posTenantInPath = requireManagerTenantVisible((req) => req.params.tenantId);
router.get("/pos/tenant-units/:tenantId", posTenantInPath);
router.get("/pos/ledger/:tenantId", posTenantInPath);
router.post("/pos/ledger/:tenantId/payments", posTenantInPath);
router.post("/pos/sales", requireManagerTenantVisible((req) => req.body?.tenantId));
// SECURITY #150 item 3: the Shop Accounts list is filtered to the Tenants the manager may see. The sales
// reads (GET /pos/sales, /pos/sales/:saleId) are scoped in the handler by the sale's Unit's Building.
router.get("/pos/ledger", requireManagerVisibleTenantIds);
router.use("/pos", posRoutes);
router.use("/financial/owner-payments", ownerPaymentsRouter);
router.use("/financial", financialRoutes);
router.use("/reports", reportRoutes);

export default router;
