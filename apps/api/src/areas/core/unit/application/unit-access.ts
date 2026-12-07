import { buildingAccessDenied, UnitRuleError } from "../domain/unit";

/**
 * WHO MAY USE A COMPANY'S UNITS (issue #108) - the routes' guards, asked again in the service.
 *
 * Every unit route sat behind its mount's guards: the admin mount authorize(ADMIN), the manager mount
 * checkRole([MANAGER]) then requireManagerScope (at least one live Building in scope). The handlers then refused a
 * manager's Building out of scope themselves (denyIfManagerBuildingDenied, 403 BUILDING_ACCESS_DENIED). So the
 * Company's ADMIN, or one of its MANAGERs for a Building in scope, may read and change its Units - and only ever in
 * the actor's own Company. A job, an export, an import or a webhook that calls a service passes no route, so the
 * service refuses everyone else itself; on the HTTP path the guards have already refused all of these but the
 * out-of-scope Building, which the service refuses with the handler's words and code.
 */
export type UnitActor = {
  userId: string;
  role: string;
  companyId: string | null;
  /** A manager's Buildings in scope (the route's requireManagerScope); absent for anyone else. */
  managerBuildingIds?: string[];
  name?: string;
  email?: string;
};

const USERS = new Set(["ADMIN", "MANAGER"]);

/** The actor is the Company's ADMIN, or one of its MANAGERs with a Building in scope. */
export function assertMayUseUnits(actor: UnitActor, companyId: string): void {
  const sameCompany = Boolean(actor.companyId) && actor.companyId === companyId;
  const inScope = actor.role !== "MANAGER" || (actor.managerBuildingIds?.length ?? 0) > 0;
  if (!sameCompany || !USERS.has(actor.role) || !inScope) {
    throw new UnitRuleError("NOT_PERMITTED", "Only the company's administrator, or a manager with a building, can use its units.", 403);
  }
}

/** Whether the actor is scoped to Buildings (a manager): denyIfManagerBuildingDenied asked only then. */
export const isScoped = (actor: UnitActor): actor is UnitActor & { managerBuildingIds: string[] } => actor.role === "MANAGER";

/** denyIfManagerBuildingDenied: a manager may reach only a Building in scope; anyone else is not asked. */
export function assertBuildingInScope(actor: UnitActor, buildingId: string | null | undefined): void {
  if (!isScoped(actor)) return;
  if (!buildingId || !(actor.managerBuildingIds ?? []).includes(buildingId)) throw buildingAccessDenied();
}

/** Whether the Company may write: platform's answer, through a port (core reads only kernel). */
export interface CompanyWritability {
  /** null when the Company may write; otherwise why it is read-only (COMPANY_DISABLED, MEMBERSHIP_EXPIRED, ...). */
  readOnlyReason(companyId: string): Promise<string | null>;
}
export const COMPANY_WRITABILITY = Symbol("UNIT_COMPANY_WRITABILITY");

export async function assertWritable(companies: CompanyWritability, companyId: string): Promise<void> {
  const readOnly = await companies.readOnlyReason(companyId);
  if (readOnly) throw new UnitRuleError("COMPANY_READ_ONLY", "Your company account is in read-only mode.", 403, undefined, undefined, readOnly);
}

/** Who asked, and the request facts the audit row records. */
export type AuditContext = { companyId: string; actor: UnitActor; ipAddress?: string; userAgent?: string };
