import { RequestMethod } from "@nestjs/common";
import { FacilityModule } from "@/business/core/facility/facility.module";
import {
  FACILITY_BULK_CREATE_ROUTES,
  FACILITY_BY_ID_ROUTES,
  FACILITY_CREATE_ROUTES,
  FACILITY_LIST_ROUTES,
} from "@/business/core/facility/presentation/facility.routes";
import { companyWritability } from "@/platform/access/company-writability";
import type { BoundRoute } from "./chain";

/** #103, #104: the Company's facilities - FacilityModule, as the composition root registers it. */
export const facilityModule = () => FacilityModule.register({ companyWritability });

/**
 * Every facility route of one mount, with the method its chain is bound to (#103, #104). Each pair is bound
 * EXACTLY ONCE, so the chain - the one rate limiter among it - runs once per request.
 *
 * HEAD IS NOT BOUND OF ITS OWN. Express answers HEAD from a GET route (as the legacy router did, behind its
 * guards), and Nest 11 runs a middleware bound to GET for a HEAD request too (@nestjs/core middleware-module:
 * "actualRequestMethod === HEAD && requestMethod === GET"). A HEAD binding beside it would run the chain - and
 * count the rate limiter - twice on every HEAD that passes it. ported-routes.test.ts holds both halves: HEAD
 * meets the real authenticate, and the chain runs once.
 */
export function facilityRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
  return [
    { path: FACILITY_CREATE_ROUTES[mount], method: RequestMethod.POST },
    { path: FACILITY_BULK_CREATE_ROUTES[mount], method: RequestMethod.POST },
    { path: FACILITY_LIST_ROUTES[mount], method: RequestMethod.GET },
    { path: FACILITY_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: FACILITY_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: FACILITY_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}

/** #104: the facility :param template of one mount, guarded against an undecodable segment. */
export const facilityParamTemplateOf = (mount: "admin" | "manager"): string => FACILITY_BY_ID_ROUTES[mount];
