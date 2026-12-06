/*
 * THE HARNESS LANE `m2-hrm-branches-module` (#121): the module half of m2-hrm-branches.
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
import { buildingUnitsRoutes } from "@/routes/admin/building/Building.Routes";
import { authorize } from "@/middlewares/auth";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import branchRoutes from "@/routes/admin/branch/Branch.Routes";

export function mount(app: Express): void {
  /*
   * M2 lane `m2-hrm-branches`, PORTED BY TICKET 66 from origin/m2-hrm-branches (dd2d600b), its module
   * half: /branches/:branchId/units (buildingUnitsRoutes) and /branches - Branch.Routes.ts IS the
   * module's branchCoreRoutes, re-exported (`export { branchCoreRoutes as default } from
   * "../building/Building.Routes"`), the legacy /branches alias of the buildings reads. At
   * routes/admin/index.ts:206 and :210, behind requireWritableCompany and authorize(ADMIN), with
   * registerBooksModulePorts() as the whole lane had it (src/index.ts's composition root).
   */
  registerBooksModulePorts();
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/branches/:branchId/units", buildingUnitsRoutes); // admin/index.ts:206
  admin.use("/branches", branchRoutes); // admin/index.ts:210
  app.use("/api/v1/admin", admin);
}
