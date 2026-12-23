import { RequestMethod } from "@nestjs/common";
import { UnitTypeModule } from "@/business/core/unit-type/unit-type.module";
import { UNIT_TYPE_BULK_ROUTES, UNIT_TYPE_BY_ID_ROUTES, UNIT_TYPE_ROUTES } from "@/business/core/unit-type/presentation/unit-type.routes";
import { companyWritability } from "@/platform/access/company-writability";
import type { BoundRoute } from "./chain";

/** #105: the Company's unit types - UnitTypeModule, as the composition root registers it. */
export const unitTypeModule = () => UnitTypeModule.register({ companyWritability });

/**
 * #105: every unit-type route of one mount (UnitTypeCompany.Routes.ts served both). Each pair bound EXACTLY ONCE,
 * HEAD not of its own - as facilityRoutesOf says.
 */
export function unitTypeRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
  return [
    { path: UNIT_TYPE_ROUTES[mount], method: RequestMethod.GET },
    { path: UNIT_TYPE_BULK_ROUTES[mount], method: RequestMethod.POST },
    { path: UNIT_TYPE_ROUTES[mount], method: RequestMethod.POST },
    { path: UNIT_TYPE_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: UNIT_TYPE_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: UNIT_TYPE_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}

/** #105: /unit-types/<raw> (recorded in unit-types-handover.test.ts). */
export const unitTypeParamTemplateOf = (mount: "admin" | "manager"): string => UNIT_TYPE_BY_ID_ROUTES[mount];
