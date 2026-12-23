import { RequestMethod } from "@nestjs/common";
import { BuildingModule } from "@/business/core/building/building.module";
import { BUILDING_BY_ID_ROUTES, BUILDING_CREATE_ROUTES, BUILDING_PICTURE_ROUTES, BUILDING_TOGGLE_STATUS_ROUTES } from "@/business/core/building/presentation/building.routes";
import type { BuildingPlanLimits } from "@/business/core/building/application/create-building";
import { companyWritability } from "@/platform/access/company-writability";
import { pmBuildingDependents } from "@/business/pm/building-dependents";
import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";
import { registerCompanyCountryReader } from "@/business/core/address/company-country-port";
import { readCompanyCountry } from "@/platform/company-country";
import { BUILDING_BUSINESSES_DEPS } from "./building-businesses";
import type { BoundRoute } from "./chain";

// Core cannot read the Company, so its country (the building pin's default, R10-C3) is handed in here, as
// Building.Routes.ts handed it in while it served the pin's read.
registerCompanyCountryReader(readCompanyCountry);

/**
 * #109: the subscription's Building limit (and its Unit limit, which never refuses), for core's building module -
 * adapted from billing's utils/plan-limits as unitPlanLimits is. checkPlanLimit reads the Company's extra-building
 * grants in both spellings of CompanyOverride.kind (b8c4f820, #108), so the PostgreSQL arm answers what MongoDB's does.
 */
const buildingPlanLimits: BuildingPlanLimits = {
  async refusal(companyId, resource, requested) {
    try {
      await checkPlanLimit(companyId, resource, requested);
      return null;
    } catch (e) {
      if (e instanceof PlanLimitError) {
        return { message: e.message, code: e.code, limit: e.limit, current: e.current, planName: e.planName, requested: e.requested };
      }
      throw e;
    }
  },
};

/** #107, #109: the Company's Buildings - BuildingModule, as the composition root registers it. */
export const buildingModule = () => BuildingModule.register({ companyWritability, pmDependents: pmBuildingDependents, planLimits: buildingPlanLimits, businesses: BUILDING_BUSINESSES_DEPS });

/**
 * #107, #109: the Building routes behind a mount's own guards. On the admin mount the canonical /buildings router and its
 * legacy /branches alias sat behind the same admin guards; POST /buildings is the registration (#109), and the /branches
 * alias's POST is retired - not bound, it falls through. The manager router has its create stub (#109). Each pair bound
 * EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
export function buildingRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
  if (mount === "manager") {
    return [
      { path: BUILDING_TOGGLE_STATUS_ROUTES.manager, method: RequestMethod.PATCH },
      { path: BUILDING_BY_ID_ROUTES.manager, method: RequestMethod.DELETE },
      { path: BUILDING_BY_ID_ROUTES.manager, method: RequestMethod.PUT },
      { path: BUILDING_CREATE_ROUTES.manager, method: RequestMethod.POST },
    ];
  }
  return [
    { path: BUILDING_TOGGLE_STATUS_ROUTES.admin, method: RequestMethod.PATCH },
    { path: BUILDING_TOGGLE_STATUS_ROUTES.branches, method: RequestMethod.PATCH },
    { path: BUILDING_BY_ID_ROUTES.admin, method: RequestMethod.DELETE },
    { path: BUILDING_BY_ID_ROUTES.branches, method: RequestMethod.DELETE },
    { path: BUILDING_BY_ID_ROUTES.admin, method: RequestMethod.PUT },
    { path: BUILDING_BY_ID_ROUTES.branches, method: RequestMethod.PUT },
    { path: BUILDING_CREATE_ROUTES.admin, method: RequestMethod.POST },
  ];
}

/** #107: the Building :param templates behind a mount's own guards (the admin mount's include the /branches alias). */
export function buildingParamTemplatesOf(mount: "admin" | "manager"): string[] {
  if (mount === "manager") return [BUILDING_TOGGLE_STATUS_ROUTES.manager, BUILDING_BY_ID_ROUTES.manager];
  return [BUILDING_TOGGLE_STATUS_ROUTES.admin, BUILDING_TOGGLE_STATUS_ROUTES.branches, BUILDING_BY_ID_ROUTES.admin, BUILDING_BY_ID_ROUTES.branches];
}

/**
 * #107 (B2/B3): the picture uploads ran the route's own multer and content check AFTER the mount's guards
 * (Building.Routes.ts: router.post("/upload/:buildingId/image", companyDocumentsUpload, validateUploadedFileContent,
 * handler)), so they are bound to the mount's upload chain.
 */
export function buildingPictureRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
  if (mount === "manager") {
    return [
      { path: BUILDING_PICTURE_ROUTES.cover.manager, method: RequestMethod.POST },
      { path: BUILDING_PICTURE_ROUTES.gallery.manager, method: RequestMethod.POST },
    ];
  }
  return [
    { path: BUILDING_PICTURE_ROUTES.cover.admin, method: RequestMethod.POST },
    { path: BUILDING_PICTURE_ROUTES.cover.branches, method: RequestMethod.POST },
    { path: BUILDING_PICTURE_ROUTES.gallery.admin, method: RequestMethod.POST },
    { path: BUILDING_PICTURE_ROUTES.gallery.branches, method: RequestMethod.POST },
  ];
}

/** #107 (B2/B3): the decode failed at the route's match, before its multer - so the mount's chain alone runs. */
export function buildingPictureParamTemplatesOf(mount: "admin" | "manager"): string[] {
  if (mount === "manager") return [BUILDING_PICTURE_ROUTES.cover.manager, BUILDING_PICTURE_ROUTES.gallery.manager];
  return [BUILDING_PICTURE_ROUTES.cover.admin, BUILDING_PICTURE_ROUTES.cover.branches, BUILDING_PICTURE_ROUTES.gallery.admin, BUILDING_PICTURE_ROUTES.gallery.branches];
}
