import { UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  STAFF_LOGIN_ROLES,
  exceedsLimit,
  isUnlimited,
  resolvePlanLimits,
  type CompanyPlanLimits,
} from "./plan-limit-rules";

export {
  isStaffRole,
  needsStaffSeat,
  resolvePlanLimits,
} from "./plan-limit-rules";

export type PlanLimitResource = "buildings" | "units" | "staff";

export class PlanLimitError extends Error {
  code = "PLAN_LIMIT_EXCEEDED";
  resource: PlanLimitResource;
  limit: number;
  current: number;

  constructor(resource: PlanLimitResource, limit: number, current: number) {
    super(
      `Plan limit exceeded for ${resource}: ${current}/${limit}. Upgrade your subscription to add more.`,
    );
    this.resource = resource;
    this.limit = limit;
    this.current = current;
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
      throw new PlanLimitError("buildings", limit, current);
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
      throw new PlanLimitError("units", limit, current);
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
      throw new PlanLimitError("staff", limit, current);
    }
  }
}
