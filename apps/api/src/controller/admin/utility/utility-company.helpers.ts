import { Response } from "express";
import { UserRole, type Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";

export async function assertUtilityCompanyInParent(
  utilityCompanyId: string,
  parentCompanyId: string,
  res: Response,
) {
  const utilityCompany = await prisma.utilityCompany.findFirst({
    where: {
      id: utilityCompanyId,
      parentCompanyId,
      isDeleted: false,
    },
    select: {
      id: true,
      name: true,
      type: true,
      parentCompanyId: true,
    },
  });

  if (!utilityCompany) {
    res.status(404).json({
      success: false,
      error: "Service provider not found",
    });
    return null;
  }

  return utilityCompany;
}

export const utilityUserListSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  phone: true,
  isActive: true,
  lastLogin: true,
  createdAt: true,
  updatedAt: true,
  utilityCompanyId: true,
  utilityCompanyIds: true,
} as const;

type UtilityUserRecord = {
  id: string;
  name: string;
  email: string;
  role: string;
  phone: string | null;
  isActive: boolean;
  lastLogin: Date | null;
  createdAt: Date;
  updatedAt: Date;
  utilityCompanyId?: string | null;
  utilityCompanyIds?: string[];
};

export function formatUtilityUser<T extends UtilityUserRecord>(user: T) {
  const { utilityCompanyId, utilityCompanyIds, ...rest } = user;
  return {
    ...rest,
    loginEnabled: user.isActive,
    utilityCompanyId: utilityCompanyId ?? null,
    utilityCompanyIds: utilityCompanyIds ?? [],
  };
}

/** Users whose primary or multi-assign list includes this company. */
export function usersAssignedToUtilityWhere(
  utilityCompanyId: string,
  parentCompanyId: string,
): Prisma.UserWhereInput {
  return {
    companyId: parentCompanyId,
    isDeleted: false,
    role: UserRole.UTILITY_ADMIN,
    OR: [
      { utilityCompanyId },
      { utilityCompanyIds: { has: utilityCompanyId } },
    ],
  };
}

export async function listUsersAssignedToUtility(
  utilityCompanyId: string,
  parentCompanyId: string,
  take?: number,
) {
  return prisma.user.findMany({
    where: usersAssignedToUtilityWhere(utilityCompanyId, parentCompanyId),
    select: utilityUserListSelect,
    orderBy: { createdAt: "desc" },
    ...(take != null ? { take } : {}),
  });
}

export async function countUsersAssignedToUtility(
  utilityCompanyId: string,
  parentCompanyId: string,
) {
  return prisma.user.count({
    where: usersAssignedToUtilityWhere(utilityCompanyId, parentCompanyId),
  });
}

/**
 * Attach a UTILITY_ADMIN to another utility company (multi-assign).
 * Keeps existing primary utilityCompanyId unless none is set.
 */
export async function assignUserToUtilityCompany(
  userId: string,
  utilityCompanyId: string,
) {
  const user = await prisma.user.findFirst({
    where: { id: userId, isDeleted: false, role: UserRole.UTILITY_ADMIN },
    select: {
      id: true,
      utilityCompanyId: true,
      utilityCompanyIds: true,
    },
  });
  if (!user) return null;

  const ids = new Set<string>(user.utilityCompanyIds ?? []);
  if (user.utilityCompanyId) ids.add(user.utilityCompanyId);
  ids.add(utilityCompanyId);

  const nextIds = [...ids];
  const primary = user.utilityCompanyId ?? utilityCompanyId;

  return prisma.user.update({
    where: { id: userId },
    data: {
      utilityCompanyId: primary,
      utilityCompanyIds: nextIds,
    },
    select: utilityUserListSelect,
  });
}

/** Detach a user from one utility; soft-delete if they have no remaining assignments. */
export async function unassignUserFromUtilityCompany(
  userId: string,
  utilityCompanyId: string,
) {
  const user = await prisma.user.findFirst({
    where: { id: userId, isDeleted: false, role: UserRole.UTILITY_ADMIN },
    select: {
      id: true,
      utilityCompanyId: true,
      utilityCompanyIds: true,
    },
  });
  if (!user) return null;

  const remaining = new Set<string>(user.utilityCompanyIds ?? []);
  if (user.utilityCompanyId) remaining.add(user.utilityCompanyId);
  remaining.delete(utilityCompanyId);

  const nextIds = [...remaining];
  if (!nextIds.length) {
    return prisma.user.update({
      where: { id: userId },
      data: {
        isDeleted: true,
        utilityCompanyId: null,
        utilityCompanyIds: [],
      },
      select: utilityUserListSelect,
    });
  }

  const nextPrimary =
    user.utilityCompanyId && remaining.has(user.utilityCompanyId)
      ? user.utilityCompanyId
      : nextIds[0];

  return prisma.user.update({
    where: { id: userId },
    data: {
      utilityCompanyId: nextPrimary,
      utilityCompanyIds: nextIds,
    },
    select: utilityUserListSelect,
  });
}

export const utilityCompanyListSelect = {
  id: true,
  name: true,
  type: true,
  email: true,
  phone: true,
  address: true,
  contactPerson: true,
  assignedBuildingIds: true,
  isOwnCompanyUtility: true,
  ratePerUnit: true,
  fixedAmount: true,
  unitLabel: true,
  buyingRate: true,
  supplierId: true,
  supplier: { select: { id: true, name: true } },
  parentCompanyId: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const utilityCompanyDetailSelect = {
  ...utilityCompanyListSelect,
  parentCompany: {
    select: { id: true, name: true },
  },
} as const;

type UtilityCompanyDetailRecord = {
  users: UtilityUserRecord[];
  _count: { users: number };
} & {
  id: string;
  name: string;
  type: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  contactPerson: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export function formatUtilityCompanyDetail(company: UtilityCompanyDetailRecord) {
  return {
    ...company,
    users: company.users.map(formatUtilityUser),
  };
}

export function resolveUtilityUserLoginEnabled(body: {
  loginEnabled?: boolean;
  isActive?: boolean;
}): boolean | undefined {
  if (body.loginEnabled !== undefined) return body.loginEnabled;
  if (body.isActive !== undefined) return body.isActive;
  return undefined;
}

/** Parent-company UTILITY_ADMINs available to assign to another utility. */
export async function listAssignableUtilityAdmins(
  parentCompanyId: string,
  excludeUtilityCompanyId?: string,
) {
  const users = await prisma.user.findMany({
    where: {
      companyId: parentCompanyId,
      role: UserRole.UTILITY_ADMIN,
      isDeleted: false,
      ...(excludeUtilityCompanyId
        ? {
            NOT: {
              OR: [
                { utilityCompanyId: excludeUtilityCompanyId },
                { utilityCompanyIds: { has: excludeUtilityCompanyId } },
              ],
            },
          }
        : {}),
    },
    select: {
      ...utilityUserListSelect,
      utilityCompany: {
        select: { id: true, name: true, type: true },
      },
    },
    orderBy: { name: "asc" },
  });

  return users.map((u) => ({
    ...formatUtilityUser(u),
    primaryCompany: u.utilityCompany
      ? {
          id: u.utilityCompany.id,
          name: u.utilityCompany.name,
          type: u.utilityCompany.type,
        }
      : null,
  }));
}
