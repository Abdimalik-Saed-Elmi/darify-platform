import { FacilityRuleError } from "../domain/facility";
import type { FacilityActor } from "./create-facility";

/**
 * WHO MAY USE A COMPANY'S FACILITIES (issue #104) - the route's guards, asked again in the service.
 *
 * Both mounts served one Express router behind their own guards: the admin mount authorize(ADMIN), the
 * manager mount checkRole([MANAGER]) then requireManagerScope (at least one live Building in scope). So the
 * same actors may read, edit and delete as may create (assertMayCreateFacility, #103): the Company's ADMIN,
 * or one of its MANAGERs with a Building in scope - and only ever in the actor's own Company. A job, an
 * export or an import that calls a service passes no route, so the service refuses everyone else itself.
 */
const USERS = new Set(["ADMIN", "MANAGER"]);

export type FacilityAction = "read" | "edit" | "delete";

export function assertMayUseFacilities(actor: FacilityActor, companyId: string, action: FacilityAction): void {
  const sameCompany = Boolean(actor.companyId) && actor.companyId === companyId;
  const inScope = actor.role !== "MANAGER" || (actor.managerBuildingIds?.length ?? 0) > 0;
  if (!sameCompany || !USERS.has(actor.role) || !inScope) {
    throw new FacilityRuleError("NOT_PERMITTED", `Only the company's administrator, or a manager with a building, can ${action} its facilities.`, 403);
  }
}
