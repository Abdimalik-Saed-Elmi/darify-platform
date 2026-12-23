import { UnitTypeRuleError } from "../domain/unit-type";

/**
 * WHO MAY USE A COMPANY'S UNIT TYPES (issue #105) - the route's guards, asked again in the service.
 *
 * Both mounts served one Express router (UnitTypeCompany.Routes.ts) behind their own guards: the admin mount
 * authorize(ADMIN), the manager mount checkRole([MANAGER]) then requireManagerScope (at least one live Building in
 * scope). So the Company's ADMIN, or one of its MANAGERs with a Building in scope, may read, create, edit and
 * delete - and only ever in the actor's own Company. A job, an export, an import or a webhook that calls a service
 * passes no route, so the service refuses everyone else itself. The shape is facility-access.ts's (#104).
 */
export type UnitTypeActor = {
  userId: string;
  role: string;
  companyId: string | null;
  /** A manager's Buildings in scope (the route's requireManagerScope); absent for anyone else. */
  managerBuildingIds?: string[];
  name?: string;
  email?: string;
};

export type UnitTypeAction = "read" | "create" | "edit" | "delete";

const USERS = new Set(["ADMIN", "MANAGER"]);

export function assertMayUseUnitTypes(actor: UnitTypeActor, companyId: string, action: UnitTypeAction): void {
  const sameCompany = Boolean(actor.companyId) && actor.companyId === companyId;
  const inScope = actor.role !== "MANAGER" || (actor.managerBuildingIds?.length ?? 0) > 0;
  if (!sameCompany || !USERS.has(actor.role) || !inScope) {
    throw new UnitTypeRuleError("NOT_PERMITTED", `Only the company's administrator, or a manager with a building, can ${action} its unit types.`, 403);
  }
}

/** Whether the Company may write: platform's answer, through a port (core reads only kernel). */
export interface CompanyWritability {
  /** null when the Company may write; otherwise why it is read-only (COMPANY_DISABLED, MEMBERSHIP_EXPIRED, ...). */
  readOnlyReason(companyId: string): Promise<string | null>;
}
export const COMPANY_WRITABILITY = Symbol("UNIT_TYPE_COMPANY_WRITABILITY");

export async function assertWritable(companies: CompanyWritability, companyId: string): Promise<void> {
  const readOnly = await companies.readOnlyReason(companyId);
  if (readOnly) throw new UnitTypeRuleError("COMPANY_READ_ONLY", "Your company account is in read-only mode.", 403, readOnly);
}

/** Who asked, and the request facts the audit row records. */
export type AuditContext = { companyId: string; actor: UnitTypeActor; ipAddress?: string; userAgent?: string };
