/**
 * Pure Plan-limit rules (no Prisma) — see plan-limits.ts for the DB-backed checks.
 *
 * A negative limit means "unlimited".
 *
 * Fallback when a Company has no active Plan:
 * - Buildings: capped by Company.maxBuildings (default 5).
 * - Units: NOT capped. Company has no per-company Unit limit, and reusing the
 *   Building cap as a Unit cap (the old behaviour) blocked a Company with one
 *   Building of more than five Units. The Building cap already bounds growth.
 * - Staff logins: 2.
 */

export type PlanLimitRole =
  | "GLOBAL_ADMIN"
  | "ADMIN"
  | "MANAGER"
  | "PROPERTY_OWNER"
  | "TENANT"
  | "UTILITY_ADMIN";

export const UNLIMITED = -1;
export const NO_PLAN_DEFAULT_MAX_BUILDINGS = 5;
export const NO_PLAN_DEFAULT_MAX_UNITS = UNLIMITED;
export const NO_PLAN_DEFAULT_MAX_STAFF_USERS = 2;

/** Login roles that occupy one of the Plan's staff-login seats. */
export const STAFF_LOGIN_ROLES: readonly PlanLimitRole[] = [
  "ADMIN",
  "MANAGER",
  "PROPERTY_OWNER",
];

export interface CompanyPlanLimits {
  maxBuildings: number;
  maxUnits: number;
  maxStaffUsers: number;
  hasActivePlan: boolean;
}

export interface CompanyPlanSnapshot {
  maxBuildings?: number | null;
  currentPlan?: {
    maxBuildings: number;
    maxUnits: number;
    maxStaffUsers: number;
    isActive: boolean;
  } | null;
}

export function resolvePlanLimits(
  company: CompanyPlanSnapshot | null | undefined,
): CompanyPlanLimits {
  const plan = company?.currentPlan;
  if (!plan?.isActive) {
    return {
      maxBuildings: company?.maxBuildings ?? NO_PLAN_DEFAULT_MAX_BUILDINGS,
      maxUnits: NO_PLAN_DEFAULT_MAX_UNITS,
      maxStaffUsers: NO_PLAN_DEFAULT_MAX_STAFF_USERS,
      hasActivePlan: false,
    };
  }
  return {
    maxBuildings: plan.maxBuildings,
    maxUnits: plan.maxUnits,
    maxStaffUsers: plan.maxStaffUsers,
    hasActivePlan: true,
  };
}

export function isUnlimited(limit: number): boolean {
  return limit < 0;
}

export function exceedsLimit(
  current: number,
  increment: number,
  limit: number,
): boolean {
  if (isUnlimited(limit)) return false;
  return current + increment > limit;
}

export function isStaffRole(role: string | null | undefined): boolean {
  return !!role && (STAFF_LOGIN_ROLES as readonly string[]).includes(role);
}

/**
 * Whether saving an Employee with `next` login settings takes a new staff-login
 * seat, given what the Employee had before (`previous`, absent on create).
 */
export function needsStaffSeat(
  next: { loginEnabled: boolean; role: string },
  previous?: {
    loginEnabled: boolean;
    role: string;
    userId?: string | null;
  } | null,
): boolean {
  if (!next.loginEnabled || !isStaffRole(next.role)) return false;
  const alreadyHoldsSeat =
    !!previous &&
    previous.loginEnabled &&
    !!previous.userId &&
    isStaffRole(previous.role);
  return !alreadyHoldsSeat;
}
