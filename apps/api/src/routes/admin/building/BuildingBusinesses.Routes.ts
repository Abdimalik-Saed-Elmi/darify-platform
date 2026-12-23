import { Router } from "express";
import { makeBuildingBusinessesHandler } from "@/controller/admin/building/BuildingBusinessesController";
import type { BuildingBusinessesDeps } from "@/business/core/building-businesses";
import { readSalesBuildingPeriods } from "@/business/sales/building-attachment.service";
import { readAssocBuildingPeriods } from "@/business/assoc/building-attachment.service";
import { readPmBuildingPeriods } from "@/business/pm/building-attachment.service";
import { MODULE_CATALOGUE } from "@/platform/entitlements/catalogue";
import { moduleUseFor } from "@/platform/access/module-use";

/**
 * COMPOSITION ROOT for the building page's "Businesses" read (Brief 16 item 6;
 * BRIEF-16-contracts.md section 3.4), mounted at /admin/buildings/:buildingId/businesses.
 *
 * The three businesses never read each other (ADR-041(c)) and core reads none of them; this file is
 * where they meet, as CODE_UNCHECKED_GLOBS ("src/routes/**") allows and as Sales.Routes.ts and
 * UnitHandover.Routes.ts do. It hands the core handler each Module's own period reader and
 * platform's answer to "may this user use that Module now?" as plain functions. It holds no logic
 * of its own and names no Prisma delegate (composition-root.ts R3).
 *
 * NOT behind `requireModule`: the read answers for a Company with neither switched Module. The
 * entitlement is applied per business INSIDE the core read: at use `none` the entry is answered
 * with no periods and that Module's reader is never called (ADR-008 as amended).
 */

export const BUILDING_BUSINESSES_DEPS: BuildingBusinessesDeps = {
  sources: [
    { business: "sales", name: MODULE_CATALOGUE.sales.name, switched: true, periods: (db, companyId, buildingId) => readSalesBuildingPeriods(db, companyId, buildingId) },
    { business: "assoc", name: MODULE_CATALOGUE.assoc.name, switched: true, periods: (db, companyId, buildingId) => readAssocBuildingPeriods(db, companyId, buildingId) },
    { business: "pm", name: MODULE_CATALOGUE.pm.name, switched: false, periods: (db, companyId, buildingId) => readPmBuildingPeriods(db, companyId, buildingId) },
  ],
  // A switched Module's use for THIS user: the check a GET on the Module's own routes gets (released
  // on the deployment, the Company's Current Use, the user's own grant, the role). Any refusal is none.
  moduleUse: (actor, capability) => moduleUseFor(actor, capability),
};

const router = Router({ mergeParams: true });

router.get("/", makeBuildingBusinessesHandler(BUILDING_BUSINESSES_DEPS));

export default router;
