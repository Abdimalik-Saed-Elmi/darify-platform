import { UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  STAFF_LOGIN_ROLES,
  exceedsLimit,
  isUnlimited,
  planLimitRefusal,
  resolvePlanLimits,
  type CompanyPlanLimits,
  type PlanLimitResource,
} from "./plan-limit-rules";

export {
  isStaffRole,
  needsStaffSeat,
  resolvePlanLimits,
  type PlanLimitResource,
} from "./plan-limit-rules";

/**
 * Refused by a Plan limit. `code`, `limit` and `current` keep their meaning in the 403 body
 * (ADR-018); `planName` and `requested` are added, and the sentence is the round 10 E4 one.
 */
export class PlanLimitError extends Error {
  code = "PLAN_LIMIT_EXCEEDED";
  resource: PlanLimitResource;
  limit: number;
  current: number;
  /** How many this request would add. */
  requested: number;
  /** The active Plan's name, or null without one. */
  planName: string | null;

  constructor(resource: PlanLimitResource, limit: number, current: number, requested = 1, planName: string | null = null) {
    super(planLimitRefusal({ resource, limit, current, requested, planName }));
    this.resource = resource;
    this.limit = limit;
    this.current = current;
    this.requested = requested;
    this.planName = planName;
  }
}

const STAFF_ROLES = STAFF_LOGIN_ROLES as UserRole[];

/**
 * The effective limits for a Company. Without an active Plan, Buildings are
 * capped by Company.maxBuildings and Units are uncapped — see plan-limit-rules.ts.
 */
export async function getCompanyPlanLimits(
  companyId: string,
): Promise<CompanyPlanLimits> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: {
      maxBuildings: true,
      currentPlan: {
        select: {
          name: true,
          maxBuildings: true,
          maxUnits: true,
          maxStaffUsers: true,
          isActive: true,
        },
      },
    },
  });

  return resolvePlanLimits(company);
}

export async function checkPlanLimit(
  companyId: string,
  resource: PlanLimitResource,
  increment = 1,
): Promise<void> {
  const limits = await getCompanyPlanLimits(companyId);

  if (resource === "buildings") {
    const limit = limits.maxBuildings;
    if (isUnlimited(limit)) return;

    const current = await prisma.building.count({
      where: { companyId, isDeleted: false },
    });

    if (exceedsLimit(current, increment, limit)) {
      throw new PlanLimitError("buildings", limit, current, increment, limits.planName);
    }
    return;
  }

  if (resource === "units") {
    const limit = limits.maxUnits;
    if (isUnlimited(limit)) return;

    const current = await prisma.unit.count({
      where: { companyId, isDeleted: false },
    });

    if (exceedsLimit(current, increment, limit)) {
      throw new PlanLimitError("units", limit, current, increment, limits.planName);
    }
    return;
  }

  if (resource === "staff") {
    const limit = limits.maxStaffUsers;
    if (isUnlimited(limit)) return;

    const current = await prisma.user.count({
      where: {
        companyId,
        isDeleted: false,
        role: { in: STAFF_ROLES },
      },
    });

    if (exceedsLimit(current, increment, limit)) {
      throw new PlanLimitError("staff", limit, current, increment, limits.planName);
    }
  }
}
