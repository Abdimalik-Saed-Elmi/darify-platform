import { UserRole } from "@prisma/client";
import type { UtilityType } from "@prisma/client";
import prisma from "@/lib/prisma";

/**
 * WHICH UTILITY PROVIDER A PORTAL USER WORKS FOR. Moved from controller/utility/utility.helpers.ts with the portal's
 * settings (#233, P2-19) so that the NestJS routes and the Express ones that remain ask one place; resolveUtilityContext
 * there answers the 403 for the Express handlers.
 */
export type UtilityCompanySummary = {
  id: string;
  name: string;
  type: UtilityType;
  ratePerUnit: number | null;
  fixedAmount: number | null;
  unitLabel: string;
  paymentInstructions: string | null;
  parentCompanyId: string;
  assignedBuildingIds: string[];
  isOwnCompanyUtility: boolean;
  isActive: boolean;
};

export type UtilityContext = {
  userId: string;
  utilityCompanyId: string;
  parentCompanyId: string;
  assignedUtilityCompanyIds: string[];
  utilityCompany: UtilityCompanySummary;
};

const utilityCompanySelect = {
  id: true,
  name: true,
  type: true,
  ratePerUnit: true,
  fixedAmount: true,
  unitLabel: true,
  paymentInstructions: true,
  parentCompanyId: true,
  assignedBuildingIds: true,
  isOwnCompanyUtility: true,
  isActive: true,
} as const;

const portalUserWhere = (userId: string) => ({ id: userId, role: UserRole.UTILITY_ADMIN, isDeleted: false, isActive: true });

/** The Company a provider serves: the added `companyId` of its settings rows on PostgreSQL (ADR-054). */
export async function parentCompanyIdOf(utilityCompanyId: string): Promise<string> {
  const { parentCompanyId } = await prisma.utilityCompany.findUniqueOrThrow({ where: { id: utilityCompanyId }, select: { parentCompanyId: true } });
  return parentCompanyId;
}

/** Resolve all company IDs a utility admin may access. */
export function resolveAssignedCompanyIds(user: {
  utilityCompanyId: string | null;
  utilityCompanyIds: string[];
}): string[] {
  const ids = new Set<string>();
  if (user.utilityCompanyId) ids.add(user.utilityCompanyId);
  for (const id of user.utilityCompanyIds ?? []) {
    if (id) ids.add(id);
  }
  return [...ids];
}

/** The provider asked for when it is assigned, else the active one, else the first. "" asks for none. */
function pickRequestedCompanyId(requested: string, assignedIds: string[], primaryId: string | null): string | null {
  if (requested && assignedIds.includes(requested)) return requested;
  if (primaryId && assignedIds.includes(primaryId)) return primaryId;
  return assignedIds[0] ?? null;
}

const notConfigured = { ok: false as const, error: "Service provider account not configured" };

/** The portal user's context, or the sentence of the 403 that refuses it. Writes a legacy user's missing utilityCompanyIds. */
export async function findUtilityContext(
  userId: string,
  requestedId: string,
): Promise<{ ok: true; ctx: UtilityContext } | { ok: false; error: string }> {
  const user = await prisma.user.findFirst({
    where: portalUserWhere(userId),
    select: {
      id: true,
      companyId: true,
      utilityCompanyId: true,
      utilityCompanyIds: true,
    },
  });
  if (!user) return notConfigured;

  const assignedIds = resolveAssignedCompanyIds(user);
  if (!assignedIds.length) return notConfigured;

  // Backfill utilityCompanyIds for legacy single-assign users
  if (
    user.utilityCompanyId &&
    !(user.utilityCompanyIds ?? []).includes(user.utilityCompanyId)
  ) {
    await prisma.user.update({
      where: { id: user.id },
      data: { utilityCompanyIds: assignedIds },
    });
  }

  const selectedId = pickRequestedCompanyId(requestedId, assignedIds, user.utilityCompanyId);
  if (!selectedId) return notConfigured;

  const utilityCompany = await prisma.utilityCompany.findFirst({
    where: { id: selectedId, isDeleted: false },
    select: utilityCompanySelect,
  });
  if (!utilityCompany) return notConfigured;
  if (!utilityCompany.isActive) return { ok: false, error: "Service provider is inactive" };

  return {
    ok: true,
    ctx: {
      userId: user.id,
      utilityCompanyId: utilityCompany.id,
      parentCompanyId: utilityCompany.parentCompanyId,
      assignedUtilityCompanyIds: assignedIds,
      utilityCompany,
    },
  };
}

/** List all active utility companies assigned to the current utility admin. */
export async function listAssignedUtilityCompanies(userId: string) {
  const user = await prisma.user.findFirst({
    where: portalUserWhere(userId),
    select: {
      utilityCompanyId: true,
      utilityCompanyIds: true,
    },
  });
  if (!user) return [];

  const assignedIds = resolveAssignedCompanyIds(user);
  if (!assignedIds.length) return [];

  const companies = await prisma.utilityCompany.findMany({
    where: {
      id: { in: assignedIds },
      isDeleted: false,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      type: true,
      ratePerUnit: true,
      fixedAmount: true,
      unitLabel: true,
    },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });

  return companies.map((c) => ({
    ...c,
    isActiveContext: c.id === user.utilityCompanyId,
  }));
}

export async function setActiveUtilityCompany(
  userId: string,
  utilityCompanyId: string,
): Promise<boolean> {
  const user = await prisma.user.findFirst({
    where: portalUserWhere(userId),
    select: {
      utilityCompanyId: true,
      utilityCompanyIds: true,
    },
  });
  if (!user) return false;

  const assignedIds = resolveAssignedCompanyIds(user);
  if (!assignedIds.includes(utilityCompanyId)) return false;

  const company = await prisma.utilityCompany.findFirst({
    where: { id: utilityCompanyId, isDeleted: false, isActive: true },
    select: { id: true },
  });
  if (!company) return false;

  await prisma.user.update({
    where: { id: userId },
    data: { utilityCompanyId },
  });
  return true;
}
