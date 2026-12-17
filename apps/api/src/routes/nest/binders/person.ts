import { RequestMethod } from "@nestjs/common";
import { PersonModule } from "@/areas/core/person/person.module";
import { PERSON_BY_ID_ROUTE, PERSON_CREATE_ROUTE, PERSON_LIST_ROUTE } from "@/areas/core/person/presentation/person.routes";
import { companyWritability } from "@/areas/platform/access/company-writability";
import type { BoundRoute } from "./chain";

/** #106: the Company's Persons - PersonModule, as the composition root registers it. */
export const personModule = () => PersonModule.register({ companyWritability });

/**
 * #106: the Company's Persons, on the admin mount only (src/routes/admin/index.ts mounts /persons there and
 * nowhere else). Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says. POST
 * /persons/:personId/owner-login is platform's and stays on Express: it is not bound here, so it falls through.
 */
export function personRoutes(): BoundRoute[] {
  return [
    { path: PERSON_LIST_ROUTE, method: RequestMethod.GET },
    { path: PERSON_CREATE_ROUTE, method: RequestMethod.POST },
    { path: PERSON_BY_ID_ROUTE, method: RequestMethod.GET },
  ];
}

/** #106: /persons/<raw> - the legacy Person router's `/:personId` layer failed the decode after the admin mount's chain. */
export const personParamTemplates = (): string[] => [PERSON_BY_ID_ROUTE];
