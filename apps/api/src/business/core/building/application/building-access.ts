import { BUILDING_ACCESS_DENIED, BuildingRuleError } from "../domain/building";

/**
 * WHO MAY CHANGE A BUILDING, AND THE PORTS EVERY BUILDING EDIT SHARES (issue #107).
 *
 * The rules are checked in the application service as well as in the route. The HTTP routes keep their
 * guard chain byte for byte (authenticate, writable Company, role, manager scope); a job, an import or a
 * webhook that calls a service passes none of it, so the service asks again:
 *   - the actor belongs to this Company and is its ADMIN, or one of its MANAGERs;
 *   - a MANAGER only for a Building in scope - the route's requireManagerScope then the handler's
 *     denyIfManagerBuildingDenied, whose refusal (403 BUILDING_ACCESS_DENIED) comes before any read;
 *   - the Company is writable (the route's requireWritableCompany), through a port, because whether a
 *     Company is read-only is platform's to answer and core reads only kernel.
 * On the HTTP path the guards have already refused all of these but the manager's out-of-scope Building,
 * which the Express handler itself refused - and the service refuses it with the same words and code.
 */

/** Who is asking, and the request facts the audit row records. */
export type BuildingActor = {
  userId: string;
  role: string;
  companyId: string | null;
  /** A manager's Buildings in scope (the route's requireManagerScope); absent for anyone else. */
  managerBuildingIds?: string[];
  name?: string;
  email?: string;
};
export type BuildingAuditContext = { companyId: string; actor: BuildingActor; ipAddress?: string; userAgent?: string };

export interface BuildingCompanyWritability {
  /** null when the Company may write; otherwise why it is read-only (COMPANY_DISABLED, MEMBERSHIP_EXPIRED, ...). */
  readOnlyReason(companyId: string): Promise<string | null>;
}

export const BUILDING_REPOSITORY = Symbol("BUILDING_REPOSITORY");
export const BUILDING_AUDIT_TRAIL = Symbol("BUILDING_AUDIT_TRAIL");
export const BUILDING_COMPANY_WRITABILITY = Symbol("BUILDING_COMPANY_WRITABILITY");

const EDITORS = new Set(["ADMIN", "MANAGER"]);

export function assertMayEditBuilding(actor: BuildingActor, companyId: string, buildingId: string): void {
  const sameCompany = Boolean(actor.companyId) && actor.companyId === companyId;
  if (!sameCompany || !EDITORS.has(actor.role)) {
    throw new BuildingRuleError("NOT_PERMITTED", "Only the company's administrator, or a manager of the building, can change a building.", 403);
  }
  if (actor.role === "MANAGER" && !(actor.managerBuildingIds ?? []).includes(buildingId)) {
    throw new BuildingRuleError("BUILDING_ACCESS_DENIED", BUILDING_ACCESS_DENIED, 403);
  }
}

export async function assertCompanyWritable(companies: BuildingCompanyWritability, companyId: string): Promise<void> {
  const readOnly = await companies.readOnlyReason(companyId);
  if (readOnly) throw new BuildingRuleError("COMPANY_READ_ONLY", "Your company account is in read-only mode.", 403, readOnly);
}
