import { randomInt } from "crypto";
import { Response } from "express";
import { UtilityType, UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { AuthRequest } from "@/middlewares/auth";

export const DEFAULT_UNIT_LABEL: Record<UtilityType, string> = {
  ELECTRICITY: "KW",
  WATER: "m³",
  WASTE: "fee",
};

export const METERED_UTILITY_TYPES: UtilityType[] = [
  UtilityType.ELECTRICITY,
  UtilityType.WATER,
];

export function isMeteredUtility(type: UtilityType): boolean {
  return type === UtilityType.ELECTRICITY || type === UtilityType.WATER;
}

export function isWasteUtility(type: UtilityType): boolean {
  return type === UtilityType.WASTE;
}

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
  isDeleted: true,
} as const;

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

function pickRequestedCompanyId(
  req: AuthRequest,
  assignedIds: string[],
  primaryId: string | null,
): string | null {
  const headerRaw =
    req.headers["x-utility-company-id"] ??
    req.headers["X-Utility-Company-Id"];
  const header =
    typeof headerRaw === "string"
      ? headerRaw.trim()
      : Array.isArray(headerRaw)
        ? headerRaw[0]?.trim()
        : "";
  const queryRaw = req.query.utilityCompanyId;
  const fromQuery =
    typeof queryRaw === "string"
      ? queryRaw.trim()
      : Array.isArray(queryRaw)
        ? String(queryRaw[0] ?? "").trim()
        : "";

  const requested = header || fromQuery;
  if (requested && assignedIds.includes(requested)) {
    return requested;
  }
  if (primaryId && assignedIds.includes(primaryId)) {
    return primaryId;
  }
  return assignedIds[0] ?? null;
}

export async function resolveUtilityContext(
  req: AuthRequest,
  res: Response,
): Promise<UtilityContext | null> {
  const userId = req.user!.id;

  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      role: UserRole.UTILITY_ADMIN,
      isDeleted: false,
      isActive: true,
    },
    select: {
      id: true,
      companyId: true,
      utilityCompanyId: true,
      utilityCompanyIds: true,
    },
  });

  if (!user) {
    res.status(403).json({
      success: false,
      error: "Service provider account not configured",
    });
    return null;
  }

  const assignedIds = resolveAssignedCompanyIds(user);
  if (!assignedIds.length) {
    res.status(403).json({
      success: false,
      error: "Service provider account not configured",
    });
    return null;
  }

  // Backfill utilityCompanyIds for legacy single-assign users
  if (
    user.utilityCompanyId &&
    !(user.utilityCompanyIds ?? []).includes(user.utilityCompanyId)
  ) {
    const nextIds = resolveAssignedCompanyIds(user);
    await prisma.user.update({
      where: { id: user.id },
      data: { utilityCompanyIds: nextIds },
    });
  }

  const selectedId = pickRequestedCompanyId(
    req,
    assignedIds,
    user.utilityCompanyId,
  );
  if (!selectedId) {
    res.status(403).json({
      success: false,
      error: "Service provider account not configured",
    });
    return null;
  }

  const utilityCompany = await prisma.utilityCompany.findFirst({
    where: {
      id: selectedId,
      isDeleted: false,
    },
    select: utilityCompanySelect,
  });

  if (!utilityCompany) {
    res.status(403).json({
      success: false,
      error: "Service provider account not configured",
    });
    return null;
  }

  if (!utilityCompany.isActive) {
    res.status(403).json({
      success: false,
      error: "Service provider is inactive",
    });
    return null;
  }

  return {
    userId: user.id,
    utilityCompanyId: utilityCompany.id,
    parentCompanyId: utilityCompany.parentCompanyId,
    assignedUtilityCompanyIds: assignedIds,
    utilityCompany: {
      id: utilityCompany.id,
      name: utilityCompany.name,
      type: utilityCompany.type,
      ratePerUnit: utilityCompany.ratePerUnit,
      fixedAmount: utilityCompany.fixedAmount,
      unitLabel: utilityCompany.unitLabel,
      paymentInstructions: utilityCompany.paymentInstructions,
      parentCompanyId: utilityCompany.parentCompanyId,
      assignedBuildingIds: utilityCompany.assignedBuildingIds,
      isOwnCompanyUtility: utilityCompany.isOwnCompanyUtility,
      isActive: utilityCompany.isActive,
    },
  };
}

/** List all active utility companies assigned to the current utility admin. */
export async function listAssignedUtilityCompanies(userId: string) {
  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      role: UserRole.UTILITY_ADMIN,
      isDeleted: false,
      isActive: true,
    },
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
    where: {
      id: userId,
      role: UserRole.UTILITY_ADMIN,
      isDeleted: false,
      isActive: true,
    },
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

export async function generateBillNumber(utilityCompanyId: string): Promise<string> {
  const year = String(new Date().getFullYear()).slice(-2);
  const maxAttempts = 20;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const digits = String(randomInt(0, 10000)).padStart(4, "0");
    const billNumber = `Bill-${year}-${digits}`;

    const existing = await prisma.utilityBill.findFirst({
      where: { utilityCompanyId, billNumber },
      select: { id: true },
    });
    if (!existing) {
      return billNumber;
    }
  }

  throw new Error("Unable to generate a unique bill number");
}
