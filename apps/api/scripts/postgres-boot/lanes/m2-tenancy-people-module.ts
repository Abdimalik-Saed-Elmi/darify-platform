/*
 * THE HARNESS LANE `m2-tenancy-people-module` (#121): the module half of m2-tenancy-people.
 *
 * #121 split the MIXED lane `m2-tenancy-people` of lane-mounts.ts (c7af2230) in two: `m2-tenancy-people-module` mounts the
 * buildings/core module's routers and nothing else, `m2-tenancy-people-rest` mounts the rest. Each half is
 * that block's mounts, VERBATIM, in that block's order, behind that block's portal middleware; the
 * union of the two route tables is the old lane's table (scripts/p2/lane-split/evidence/split-proof.json). The
 * comparator lane of the same name (scripts/ab-comparator/lanes.ts) compares exactly this half.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";
import { authorize } from "@/middlewares/auth";
import facilityCompanyRoutes from "@/routes/admin/facility/FacilityCompany.Routes";
import unitTypeCompanyRoutes from "@/routes/admin/unit-type/UnitTypeCompany.Routes";
import personRoutes from "@/routes/admin/person/Person.Routes";

export function mount(app: Express): void {
  /*
   * M2 lane `m2-tenancy-people` (tickets 46 and 61), its module half: facilities, unit types and
   * persons. admin: src/routes/admin/index.ts:100-108 - (authenticate: harness), requireWritableCompany,
   * authorize(ADMIN), then the mounts in that file's own order (none of the three has a
   * requirePmForWrites in front of it there). manager: Manager.Routes.ts:59-62 then :87-89.
   */
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/facilities", facilityCompanyRoutes);
  admin.use("/unit-types", unitTypeCompanyRoutes);
  admin.use("/persons", personRoutes);
  app.use("/api/v1/admin", admin);

  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  manager.use("/facilities", facilityCompanyRoutes);
  manager.use("/unit-types", unitTypeCompanyRoutes);
  app.use("/api/v1/manager", manager);
}
