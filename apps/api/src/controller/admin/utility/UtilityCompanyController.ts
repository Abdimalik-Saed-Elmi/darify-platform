import { Request as ExpressRequest, Response } from "express";
import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { UserRole, UtilityType } from "@prisma/client";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  utilityCompanyCreateSchema,
  utilityCompanyListQuerySchema,
  utilityCompanyUpdateSchema,
} from "@/validation/admin/utility/UtilityValidation";
import {
  countUsersAssignedToUtility,
  formatUtilityCompanyDetail,
  listAssignableUtilityAdmins,
  listUsersAssignedToUtility,
  utilityCompanyDetailSelect,
  utilityCompanyListSelect,
} from "./utility-company.helpers";
import { validateAssignedBuildingIds } from "@/services/utility/utility-building.service";
import { markSupplierUtilitiesStale } from "@/services/books/supplier-utility-version";
import { DEFAULT_UNIT_LABEL } from "@/controller/utility/utility.helpers";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/**
 * Rate fields from the admin form. The selling rate is per unit (metered) or a
 * flat fee (waste); the buying rate and Supplier are kept only for in-house
 * providers (external ones never show any buying side).
 */
type RateData = {
  ratePerUnit?: number | null;
  fixedAmount?: number | null;
  buyingRate?: number | null;
  supplierId?: string | null;
};

async function planRateData(
  parentCompanyId: string,
  body: {
    ratePerUnit?: number | null;
    fixedAmount?: number | null;
    buyingRate?: number | null;
    supplierId?: string | null;
  },
  effective: { type: string; isOwnCompanyUtility: boolean },
): Promise<{ data: RateData } | { error: string }> {
  const isWaste = effective.type === "WASTE";
  const data: RateData = {};
  if (body.ratePerUnit !== undefined && !isWaste) data.ratePerUnit = body.ratePerUnit;
  if (body.fixedAmount !== undefined && isWaste) data.fixedAmount = body.fixedAmount;
  if (effective.isOwnCompanyUtility) {
    if (body.buyingRate !== undefined) data.buyingRate = body.buyingRate;
    if (body.supplierId !== undefined) {
      if (body.supplierId) {
        const supplier = await prisma.supplier.findFirst({
          where: { id: body.supplierId, companyId: parentCompanyId },
          select: { id: true },
        });
        if (!supplier) return { error: "Supplier not found" };
      }
      data.supplierId = body.supplierId || null;
    }
  }
  return { data };
}

async function withUserCounts<T extends { id: string }>(
  companies: T[],
  parentCompanyId: string,
): Promise<Array<T & { _count: { users: number } }>> {
  return Promise.all(
    companies.map(async (c) => ({
      ...c,
      _count: {
        users: await countUsersAssignedToUtility(c.id, parentCompanyId),
      },
    })),
  );
}

/** GET /admin/utility-companies */
export const listUtilityCompanies = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const parsed = utilityCompanyListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { type, search } = parsed.data;

    const where: Prisma.UtilityCompanyWhereInput = {
      parentCompanyId,
      isDeleted: false,
      ...(type ? { type } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
              { contactPerson: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const companies = await prisma.utilityCompany.findMany({
      where,
      select: utilityCompanyListSelect,
      orderBy: [{ type: "asc" }, { name: "asc" }],
    });

    const data = await withUserCounts(companies, parentCompanyId);

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error listing utility companies:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list service providers",
    });
  }
};

/** GET /admin/utility-companies/assignable-users */
export const listAssignableUtilityUsers = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const excludeUtilityCompanyId =
      typeof req.query.excludeUtilityCompanyId === "string"
        ? req.query.excludeUtilityCompanyId
        : undefined;

    const users = await listAssignableUtilityAdmins(
      parentCompanyId,
      excludeUtilityCompanyId,
    );

    return res.status(200).json({ success: true, data: users });
  } catch (error) {
    logger.error("Error listing assignable utility users:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list assignable users",
    });
  }
};

/** GET /admin/utility-companies/:utilityCompanyId */
export const getUtilityCompanyById = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId } = req.params;

    const company = await prisma.utilityCompany.findFirst({
      where: {
        id: utilityCompanyId,
        parentCompanyId,
        isDeleted: false,
      },
      select: utilityCompanyDetailSelect,
    });

    if (!company) {
      return res.status(404).json({
        success: false,
        error: "Service provider not found",
      });
    }

    const [users, userCount] = await Promise.all([
      listUsersAssignedToUtility(utilityCompanyId, parentCompanyId, 10),
      countUsersAssignedToUtility(utilityCompanyId, parentCompanyId),
    ]);

    return res.status(200).json({
      success: true,
      data: formatUtilityCompanyDetail({
        ...company,
        users,
        _count: { users: userCount },
      }),
    });
  } catch (error) {
    logger.error("Error fetching utility company:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch service provider",
    });
  }
};

/** POST /admin/utility-companies */
export const createUtilityCompany = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const parsed = utilityCompanyCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      name,
      type,
      email,
      phone,
      address,
      contactPerson,
      assignedBuildingIds,
      initialUser,
      assignExistingUserId,
      isOwnCompanyUtility,
    } = parsed.data;

    const validBuildingIds = assignedBuildingIds?.length
      ? await validateAssignedBuildingIds(parentCompanyId, assignedBuildingIds)
      : [];

    if (assignExistingUserId) {
      const existingAdmin = await prisma.user.findFirst({
        where: {
          id: assignExistingUserId,
          companyId: parentCompanyId,
          role: UserRole.UTILITY_ADMIN,
          isDeleted: false,
        },
        select: { id: true },
      });
      if (!existingAdmin) {
        return res.status(400).json({
          success: false,
          error: "Selected user is not an active service provider admin in this company",
        });
      }
    }

    if (initialUser) {
      const normalizedEmail = initialUser.email.toLowerCase();
      const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail },
      });
      if (existingUser) {
        const canReassign =
          existingUser.role === UserRole.UTILITY_ADMIN &&
          existingUser.companyId === parentCompanyId &&
          !existingUser.isDeleted;
        if (!canReassign) {
          return res.status(400).json({
            success: false,
            error: "Email already registered",
          });
        }
      }
    }

    const loginEnabled = initialUser?.loginEnabled ?? true;
    const hashedPassword = initialUser
      ? await bcrypt.hash(initialUser.password, 10)
      : null;

    const defaultUnitLabel = DEFAULT_UNIT_LABEL[type as UtilityType] ?? "KW";

    const rates = await planRateData(parentCompanyId, parsed.data, {
      type,
      isOwnCompanyUtility: isOwnCompanyUtility ?? false,
    });
    if ("error" in rates) {
      return res.status(400).json({ success: false, error: rates.error });
    }

    const company = await prisma.$transaction(async (tx) => {
      const created = await tx.utilityCompany.create({
        data: {
          name,
          type,
          email: email?.trim() || null,
          phone: phone?.trim() || null,
          address: address?.trim() || null,
          contactPerson: contactPerson?.trim() || null,
          assignedBuildingIds: validBuildingIds,
          unitLabel: defaultUnitLabel,
          isOwnCompanyUtility: isOwnCompanyUtility ?? false,
          ...rates.data,
          parentCompanyId,
        },
        select: utilityCompanyListSelect,
      });

      if (assignExistingUserId) {
        const user = await tx.user.findFirst({
          where: {
            id: assignExistingUserId,
            companyId: parentCompanyId,
            role: UserRole.UTILITY_ADMIN,
            isDeleted: false,
          },
          select: {
            id: true,
            utilityCompanyId: true,
            utilityCompanyIds: true,
          },
        });
        if (user) {
          const ids = new Set<string>(user.utilityCompanyIds ?? []);
          if (user.utilityCompanyId) ids.add(user.utilityCompanyId);
          ids.add(created.id);
          await tx.user.update({
            where: { id: user.id },
            data: {
              utilityCompanyId: user.utilityCompanyId ?? created.id,
              utilityCompanyIds: [...ids],
            },
          });
        }
      } else if (initialUser && hashedPassword) {
        const normalizedEmail = initialUser.email.toLowerCase();
        const existingUser = await tx.user.findUnique({
          where: { email: normalizedEmail },
          select: {
            id: true,
            role: true,
            companyId: true,
            isDeleted: true,
            utilityCompanyId: true,
            utilityCompanyIds: true,
          },
        });

        if (
          existingUser &&
          existingUser.role === UserRole.UTILITY_ADMIN &&
          existingUser.companyId === parentCompanyId &&
          !existingUser.isDeleted
        ) {
          const ids = new Set<string>(existingUser.utilityCompanyIds ?? []);
          if (existingUser.utilityCompanyId) ids.add(existingUser.utilityCompanyId);
          ids.add(created.id);
          await tx.user.update({
            where: { id: existingUser.id },
            data: {
              utilityCompanyId: existingUser.utilityCompanyId ?? created.id,
              utilityCompanyIds: [...ids],
              name: initialUser.name,
              phone: initialUser.phone?.trim() || null,
              isActive: loginEnabled,
            },
          });
        } else {
          await tx.user.create({
            data: {
              name: initialUser.name,
              email: normalizedEmail,
              password: hashedPassword,
              role: UserRole.UTILITY_ADMIN,
              phone: initialUser.phone?.trim() || null,
              isActive: loginEnabled,
              companyId: parentCompanyId,
              utilityCompanyId: created.id,
              utilityCompanyIds: [created.id],
            },
          });
        }
      }

      return created;
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "UTILITY_COMPANY",
      entityId: company.id,
      newData: company,
      description: `Registered ${type.toLowerCase()} utility company: ${name}${initialUser || assignExistingUserId ? " with user assignment" : ""}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: parentCompanyId,
      metadata: {
        utilityType: type,
        initialUserCreated: !!initialUser,
        assignedExistingUser: !!assignExistingUserId,
      },
    });

    const [withCount] = await withUserCounts([company], parentCompanyId);

    return res.status(201).json({
      success: true,
      data: withCount,
      message: "Service provider registered successfully",
    });
  } catch (error) {
    logger.error("Error creating utility company:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to register service provider",
    });
  }
};

/** PUT /admin/utility-companies/:utilityCompanyId */
export const updateUtilityCompany = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId } = req.params;

    const parsed = utilityCompanyUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.utilityCompany.findFirst({
      where: {
        id: utilityCompanyId,
        parentCompanyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Service provider not found",
      });
    }

    const body = parsed.data;

    let validBuildingIds: string[] | undefined;
    if (body.assignedBuildingIds !== undefined) {
      validBuildingIds = body.assignedBuildingIds.length
        ? await validateAssignedBuildingIds(
            parentCompanyId,
            body.assignedBuildingIds,
          )
        : [];
    }

    const typeChanged =
      body.type !== undefined && body.type !== existing.type;
    const nextUnitLabel = typeChanged
      ? DEFAULT_UNIT_LABEL[body.type as UtilityType] ?? existing.unitLabel
      : undefined;

    const rates = await planRateData(parentCompanyId, body, {
      type: body.type ?? existing.type,
      isOwnCompanyUtility: body.isOwnCompanyUtility ?? existing.isOwnCompanyUtility,
    });
    if ("error" in rates) {
      return res.status(400).json({ success: false, error: rates.error });
    }

    const updated = await prisma.utilityCompany.update({
      where: { id: utilityCompanyId },
      data: {
        ...rates.data,
        ...(body.name !== undefined && { name: body.name }),
        ...(body.type !== undefined && { type: body.type }),
        ...(nextUnitLabel !== undefined && { unitLabel: nextUnitLabel }),
        ...(body.email !== undefined && {
          email: body.email?.trim() || null,
        }),
        ...(body.phone !== undefined && {
          phone: body.phone?.trim() || null,
        }),
        ...(body.address !== undefined && {
          address: body.address?.trim() || null,
        }),
        ...(body.contactPerson !== undefined && {
          contactPerson: body.contactPerson?.trim() || null,
        }),
        ...(validBuildingIds !== undefined && {
          assignedBuildingIds: validBuildingIds,
        }),
        ...(body.isActive !== undefined && { isActive: body.isActive }),
        ...(body.isOwnCompanyUtility !== undefined && {
          isOwnCompanyUtility: body.isOwnCompanyUtility,
        }),
      },
      select: utilityCompanyListSelect,
    });

    // Its Supplier or buying rate changed: Invoices carrying its charges are re-posted with the new share.
    const after = await prisma.utilityCompany.findUnique({ where: { id: utilityCompanyId }, select: { supplierId: true, buyingRate: true } });
    if (after && (after.supplierId !== existing.supplierId || after.buyingRate !== existing.buyingRate)) {
      await markSupplierUtilitiesStale(prisma as unknown as Prisma.TransactionClient, parentCompanyId);
    }

    await createAuditLog({
      action: "UPDATE",
      entityType: "UTILITY_COMPANY",
      entityId: utilityCompanyId,
      oldData: existing,
      newData: updated,
      description: typeChanged
        ? `Updated utility company: ${updated.name} (type ${existing.type} → ${updated.type})`
        : `Updated utility company: ${updated.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: parentCompanyId,
      metadata: typeChanged
        ? { previousType: existing.type, newType: updated.type }
        : undefined,
    });

    const [withCount] = await withUserCounts([updated], parentCompanyId);

    return res.status(200).json({
      success: true,
      data: withCount,
      message: "Service provider updated successfully",
    });
  } catch (error) {
    logger.error("Error updating utility company:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update service provider",
    });
  }
};

/** DELETE /admin/utility-companies/:utilityCompanyId */
export const deleteUtilityCompany = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId } = req.params;

    const existing = await prisma.utilityCompany.findFirst({
      where: {
        id: utilityCompanyId,
        parentCompanyId,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Service provider not found",
      });
    }

    const assignedUsers = await listUsersAssignedToUtility(
      utilityCompanyId,
      parentCompanyId,
    );

    await prisma.$transaction(async (tx) => {
      for (const user of assignedUsers) {
        const remaining = new Set<string>(user.utilityCompanyIds ?? []);
        if (user.utilityCompanyId) remaining.add(user.utilityCompanyId);
        remaining.delete(utilityCompanyId);
        const nextIds = [...remaining];

        if (!nextIds.length) {
          await tx.user.update({
            where: { id: user.id },
            data: {
              isDeleted: true,
              utilityCompanyId: null,
              utilityCompanyIds: [],
            },
          });
        } else {
          const nextPrimary =
            user.utilityCompanyId && remaining.has(user.utilityCompanyId)
              ? user.utilityCompanyId
              : nextIds[0];
          await tx.user.update({
            where: { id: user.id },
            data: {
              utilityCompanyId: nextPrimary,
              utilityCompanyIds: nextIds,
            },
          });
        }
      }

      await tx.utilityCompany.update({
        where: { id: utilityCompanyId },
        data: { isDeleted: true, isActive: false },
      });
    });

    await createAuditLog({
      action: "DELETE",
      entityType: "UTILITY_COMPANY",
      entityId: utilityCompanyId,
      oldData: existing,
      description: `Removed utility company: ${existing.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: parentCompanyId,
    });

    return res.status(200).json({
      success: true,
      message: "Service provider removed successfully",
    });
  } catch (error) {
    logger.error("Error deleting utility company:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to remove service provider",
    });
  }
};
