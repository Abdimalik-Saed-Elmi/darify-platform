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
import { buildingMaintenanceRoutes } from "@/routes/admin/building/BuildingMaintenance.Routes";
import { authorize } from "@/middlewares/auth";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import hrmRoutes from "@/routes/admin/hrm/Hrm.Routes";
import branchUserRoutes from "@/routes/admin/branch/BranchUsers.Routes";
import branchReportRoutes from "@/routes/admin/branch/BranchReport.Routes";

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
  admin.use("/branches/:branchId/users", branchUserRoutes); // admin/index.ts:204
  admin.use("/branches/:branchId/reports", branchReportRoutes); // admin/index.ts:205
  admin.use(
    "/branches/:branchId/maintenance-requests",
    requirePmForWrites("/branches/:branchId/maintenance-requests"),
    buildingMaintenanceRoutes,
  ); // admin/index.ts:207
  admin.use("/hrm", hrmRoutes); // admin/index.ts:226
  app.use("/api/v1/admin", admin);
}
