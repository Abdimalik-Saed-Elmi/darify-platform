/*
 * THE HARNESS LANE `m2-hrm-branches-rest` (#121): everything of m2-hrm-branches that is not the module.
 *
 * #121 split the MIXED lane `m2-hrm-branches` of lane-mounts.ts (c7af2230) in two: `m2-hrm-branches-module` mounts the
 * buildings/core module's routers and nothing else, `m2-hrm-branches-rest` mounts the rest. Each half is
 * that block's mounts, VERBATIM, in that block's order, behind that block's portal middleware; the
 * union of the two route tables is the old lane's table (scripts/p2/lane-split/evidence/split-proof.json). The
 * comparator lane of the same name (scripts/ab-comparator/lanes.ts) compares exactly this half.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { authorize } from "@/middlewares/auth";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

/*
 * #163: the two maintenance-request reads of the /branches alias this lane compares are served by NestJS
 * (src/business/pm/maintenance, through src/routes/nest/ported-routes.ts); their Express router
 * (BuildingMaintenance.Routes.ts) is deleted. serve-aggregate.ts adds these claims to the route table (ported-claims.ts).
 */
export const ported = [
  "GET /api/v1/admin/branches/:branchId/maintenance-requests",
  "GET /api/v1/admin/branches/:branchId/maintenance-requests/:maintenanceId",
  // #214: HRM people's four reads are served by NestJS (src/business/hr/people, through src/routes/nest/binders/hr-people.ts);
  // Hrm.Routes.ts is deleted (ADR-060).
  "GET /api/v1/admin/hrm/designations",
  "GET /api/v1/admin/hrm/designations/:designationId",
  "GET /api/v1/admin/hrm/staff",
  "GET /api/v1/admin/hrm/staff/:employeeId",
  // ADR-060: the branch report's two names (src/business/core/building).
  "GET /api/v1/admin/branches/:branchId/reports",
  "GET /api/v1/admin/branches/:branchId/reports/summary",
  // ADR-060: a Building's logins (BranchUsers.Routes.ts is deleted).
  "GET /api/v1/admin/branches/:branchId/users",
  "GET /api/v1/admin/branches/:branchId/users/:userId",
  // ADR-060: allowances, deductions, salary structures and advances (src/business/hr/salary-setup).
  "GET /api/v1/admin/hrm/allowances",
  "GET /api/v1/admin/hrm/allowances/:allowanceId",
  "GET /api/v1/admin/hrm/deductions",
  "GET /api/v1/admin/hrm/deductions/:deductionId",
  "GET /api/v1/admin/hrm/salary-structures",
  "GET /api/v1/admin/hrm/salary-structures/:structureId",
  "GET /api/v1/admin/hrm/advances",
  "GET /api/v1/admin/hrm/advances/:advanceId",
  // ADR-060: payrolls and payslips (src/business/hr/payroll).
  "GET /api/v1/admin/hrm/payrolls",
  "GET /api/v1/admin/hrm/payrolls/:payrollId",
  "GET /api/v1/admin/hrm/payrolls/:payrollId/lines/:lineId",
  "GET /api/v1/admin/hrm/payslips",
  "GET /api/v1/admin/hrm/payslips/:payslipId",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-hrm-branches`, PORTED BY TICKET 66 from origin/m2-hrm-branches (dd2d600b): admin/branches'
   * users, reports and maintenance-requests children, and admin/hrm, at routes/admin/index.ts:204-207
   * and :226 (re-read on main), behind requireWritableCompany and authorize(ADMIN), with
   * registerBooksModulePorts(). buildingMaintenanceRoutes is pm's, in its own file
   * BuildingMaintenance.Routes.ts (#121), not a module router file.
   */
  registerBooksModulePorts();
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  // ADR-060: /branches/:branchId/users (admin/index.ts:204) is served by NestJS; see `ported`.
  // ADR-060: /branches/:branchId/reports (admin/index.ts:205) is served by NestJS; see `ported`.
  // #163: /branches/:branchId/maintenance-requests (admin/index.ts:207) is served by NestJS; see `ported`.
  // #214, ADR-060: /hrm (admin/index.ts:226) is served by NestJS; see `ported`.
  app.use("/api/v1/admin", admin);
}
