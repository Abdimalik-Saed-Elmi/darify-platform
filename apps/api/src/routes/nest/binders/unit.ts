import { RequestMethod } from "@nestjs/common";
import { UnitModule } from "@/business/core/unit/unit.module";
import type { UnitPlanLimits } from "@/business/core/unit/application/unit-ports";
import {
  BUILDING_UNIT_BY_ID_ROUTES,
  BUILDING_UNITS_BULK_ROUTES,
  BUILDING_UNITS_ROUTES,
  COMPANY_UNIT_BY_ID_ROUTES,
  COMPANY_UNITS_ROUTES,
  UNIT_GALLERY_UPLOAD_ROUTES,
  UNIT_IMAGE_UPLOAD_ROUTES,
  UNITS_BULK_ASSIGN_TYPE_ROUTES,
} from "@/business/core/unit/presentation/unit.routes";
import { companyWritability } from "@/platform/access/company-writability";
import { pmUnitFacts } from "@/business/pm/unit-facts";
import { activeCompanyCurrency } from "@/services/company-currency";
import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";
import type { BoundRoute } from "./chain";

/**
 * #108: the subscription's unit limit, for core's unit module. utils/plan-limits is billing's, which core may not
 * read (areas.ts), so the root adapts it: the PlanLimitError the Express handlers caught becomes the refusal they
 * answered; any other error is thrown on, as they threw it on.
 */
const unitPlanLimits: UnitPlanLimits = {
  async refusal(companyId, requested) {
    try {
      await checkPlanLimit(companyId, "units", requested);
      return null;
    } catch (e) {
      if (e instanceof PlanLimitError) {
        return { message: e.message, code: e.code, limit: e.limit, current: e.current, planName: e.planName, requested: e.requested };
      }
      throw e;
    }
  },
};

/** #108: the Company's Units - UnitModule, as the composition root registers it. */
export const unitModule = () => UnitModule.register({ companyWritability, pmFacts: pmUnitFacts, planLimits: unitPlanLimits, companyCurrency: activeCompanyCurrency });

/**
 * #108: the unit routes of the three building-unit registrations (Building.Routes.ts buildUnitsRoutes, mounted at
 * /admin/buildings/:buildingId/units, its alias /admin/branches/:branchId/units, and /manager/buildings/:buildingId/units)
 * and of /units on both mounts (UnitCompany.Routes.ts) - except the two picture uploads, which have a chain of their
 * own (unitUploadRoutesOf). Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
export function buildingUnitRoutesOf(mount: "admin" | "branches" | "manager"): BoundRoute[] {
  return [
    { path: BUILDING_UNITS_ROUTES[mount], method: RequestMethod.GET },
    { path: BUILDING_UNITS_BULK_ROUTES[mount], method: RequestMethod.POST },
    { path: BUILDING_UNITS_ROUTES[mount], method: RequestMethod.POST },
    { path: BUILDING_UNIT_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: BUILDING_UNIT_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: BUILDING_UNIT_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}
export function companyUnitRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
  return [
    { path: COMPANY_UNITS_ROUTES[mount], method: RequestMethod.GET },
    { path: UNITS_BULK_ASSIGN_TYPE_ROUTES[mount], method: RequestMethod.POST },
    { path: COMPANY_UNIT_BY_ID_ROUTES[mount], method: RequestMethod.GET },
  ];
}
/**
 * #108 C2, C3: the picture uploads. UnitCompany.Routes.ts ran multer (companyDocumentsUpload) and the content check
 * AFTER the mount's guards, on these two paths only; so their chain is the mount's with those two after it - bound
 * instead of the mount's chain, not beside it, so the rate limiter still counts once. A multer or content-check
 * error goes to next(err) and LegacyErrorFilter, the legacy global handler, as it went on Express (the upload error
 * middleware sat ahead of the routes there too, and never saw it).
 */
export function unitUploadRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
  return [
    { path: UNIT_IMAGE_UPLOAD_ROUTES[mount], method: RequestMethod.POST },
    { path: UNIT_GALLERY_UPLOAD_ROUTES[mount], method: RequestMethod.POST },
  ];
}

/**
 * #108: the building-unit templates with a :param (the list and bulk paths carry :buildingId too). A raw :buildingId /
 * :branchId failed the units mount's decode, a raw :unitId the router's (recorded in units-handover.test.ts).
 */
export function unitParamTemplatesOf(mount: "admin" | "branches" | "manager"): string[] {
  return [BUILDING_UNITS_ROUTES[mount], BUILDING_UNITS_BULK_ROUTES[mount], BUILDING_UNIT_BY_ID_ROUTES[mount]];
}

/** #108: the Company unit :param templates of a mount - the unit by id and its two picture uploads. */
export function companyUnitParamTemplatesOf(mount: "admin" | "manager"): string[] {
  return [COMPANY_UNIT_BY_ID_ROUTES[mount], UNIT_IMAGE_UPLOAD_ROUTES[mount], UNIT_GALLERY_UPLOAD_ROUTES[mount]];
}
