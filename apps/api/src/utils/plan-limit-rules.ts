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
  /** The active Plan's name, for the refusal; null without an active Plan. */
  planName: string | null;
}

export interface CompanyPlanSnapshot {
  maxBuildings?: number | null;
  currentPlan?: {
    name?: string | null;
    maxBuildings: number;
    maxUnits: number;
    maxStaffUsers: number;
    isActive: boolean;
  } | null;
}

export type PlanLimitResource = "buildings" | "units" | "staff";

const RESOURCE_NOUNS: Record<PlanLimitResource, [one: string, many: string]> = {
  buildings: ["building", "buildings"],
  units: ["unit", "units"],
  staff: ["staff login", "staff logins"],
};

function countNoun(resource: PlanLimitResource, n: number): string {
  const [one, many] = RESOURCE_NOUNS[resource];
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * The plan-limit refusal (round 10 E4). It names the Plan, the limit, what the Company has, what
 * this request adds, and who can change it: a Company admin cannot assign a Plan (ADR-027), so
 * the person is sent to Sukaan support, not to an "upgrade" they cannot perform.
 */
export function planLimitRefusal(input: {
  resource: PlanLimitResource;
  limit: number;
  current: number;
  requested: number;
  planName: string | null;
}): string {
  const allows = input.planName
    ? `Your ${input.planName} plan allows ${countNoun(input.resource, input.limit)}.`
    : `Without a subscription plan your company may have ${countNoun(input.resource, input.limit)}.`;
  return `${allows} You have ${input.current} and this adds ${input.requested}. Contact Sukaan support to move to a larger plan.`;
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
      planName: null,
    };
  }
  return {
    maxBuildings: plan.maxBuildings,
    maxUnits: plan.maxUnits,
    maxStaffUsers: plan.maxStaffUsers,
    hasActivePlan: true,
    planName: plan.name?.trim() || null,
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
