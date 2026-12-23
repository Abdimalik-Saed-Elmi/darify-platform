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
import personRoutes from "@/routes/admin/person/Person.Routes";

/*
 * #104: THE FOUR FACILITY READS THIS LANE COMPARES, NOW SERVED BY NESTJS. Their Express router
 * (FacilityCompany.Routes.ts) is deleted; serve-aggregate.ts serves them through the production composition
 * root, behind this harness's header authentication and the mounts' own guards, and adds these claims to
 * the route table - refusing to boot if NestJS does not serve one or Express still registers one
 * (ported-claims.ts). So the lane's table, and its comparator's request plan, are what they were.
 */
export const ported = [
  "GET /api/v1/admin/facilities",
  "GET /api/v1/admin/facilities/:facilityId",
  "GET /api/v1/manager/facilities",
  "GET /api/v1/manager/facilities/:facilityId",
  // #106: the two Persons reads, served by NestJS (src/business/core/person); Person.Routes.ts keeps only the
  // owner login (a POST, which this read lane does not compare).
  "GET /api/v1/admin/persons",
  "GET /api/v1/admin/persons/:personId",
  // #105: the four unit-type reads, served by NestJS (src/business/core/unit-type) on both mounts; their Express
  // router (UnitTypeCompany.Routes.ts) is deleted.
  "GET /api/v1/admin/unit-types",
  "GET /api/v1/admin/unit-types/:unitTypeId",
  "GET /api/v1/manager/unit-types",
  "GET /api/v1/manager/unit-types/:unitTypeId",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-tenancy-people` (tickets 46 and 61), its module half: facilities, unit types and
   * persons (facilities served by NestJS since #104, the Persons reads since #106, the unit types since #105: `ported`). admin: src/routes/admin/index.ts:100-108 - (authenticate: harness), requireWritableCompany,
   * authorize(ADMIN), then the mounts in that file's own order (none of the three has a
   * requirePmForWrites in front of it there). manager: Manager.Routes.ts:59-62 then :87-89.
   */
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  // #104: /facilities is served by NestJS on both mounts (src/routes/nest/ported-routes.ts); see `ported`.
  // #105: /unit-types is served by NestJS on both mounts; see `ported`.
  admin.use("/persons", personRoutes);
  app.use("/api/v1/admin", admin);

  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  // #105: /unit-types is served by NestJS (src/routes/nest/ported-routes.ts); see `ported`.
  app.use("/api/v1/manager", manager);
}
