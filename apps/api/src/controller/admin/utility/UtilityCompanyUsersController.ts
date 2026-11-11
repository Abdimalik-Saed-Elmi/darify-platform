import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { UserRole } from "@prisma/client";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { blacklistAllUserTokens } from "@/lib/token-blacklist";
import {
  utilityUserCreateSchema,
  utilityUserUpdateSchema,
} from "@/validation/admin/utility/UtilityValidation";
import {
  assertUtilityCompanyInParent,
  assignUserToUtilityCompany,
  formatUtilityUser,
  listUsersAssignedToUtility,
  resolveUtilityUserLoginEnabled,
  unassignUserFromUtilityCompany,
  usersAssignedToUtilityWhere,
  utilityUserListSelect,
} from "./utility-company.helpers";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/** GET /admin/utility-companies/:utilityCompanyId/users */
export const listUtilityCompanyUsers = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId } = req.params;
    const utilityCompany = await assertUtilityCompanyInParent(
      utilityCompanyId,
      parentCompanyId,
      res,
    );
    if (!utilityCompany) return;

    const users = await listUsersAssignedToUtility(
      utilityCompanyId,
      parentCompanyId,
    );

    return res.status(200).json({
      success: true,
      data: users.map(formatUtilityUser),
    });
  } catch (error) {
    logger.error("Error listing utility company users:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list service provider users",
    });
  }
};

/** POST /admin/utility-companies/:utilityCompanyId/users */
export const createUtilityCompanyUser = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId } = req.params;
    const utilityCompany = await assertUtilityCompanyInParent(
      utilityCompanyId,
      parentCompanyId,
      res,
    );
    if (!utilityCompany) return;

    const parsed = utilityUserCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    // Multi-assign existing utility admin to this company
    if (parsed.data.assignExistingUserId) {
      const existing = await prisma.user.findFirst({
        where: {
          id: parsed.data.assignExistingUserId,
          companyId: parentCompanyId,
          role: UserRole.UTILITY_ADMIN,
          isDeleted: false,
        },
        select: utilityUserListSelect,
      });
      if (!existing) {
        return res.status(400).json({
          success: false,
          error: "Selected user is not an active service provider admin in this company",
        });
      }

      const alreadyAssigned =
        existing.utilityCompanyId === utilityCompanyId ||
        (existing.utilityCompanyIds ?? []).includes(utilityCompanyId);
      if (alreadyAssigned) {
        return res.status(400).json({
          success: false,
          error: "User is already assigned to this service provider",
        });
      }

      const updated = await assignUserToUtilityCompany(
        existing.id,
        utilityCompanyId,
      );
      if (!updated) {
        return res.status(400).json({
          success: false,
          error: "Failed to assign user",
        });
      }

      const formattedUser = formatUtilityUser(updated);

      await createAuditLog({
        action: "UPDATE",
        entityType: "USER",
        entityId: updated.id,
        newData: {
          ...formattedUser,
          utilityCompanyId,
          utilityCompanyName: utilityCompany.name,
        },
        description: `Assigned utility admin ${updated.email} to ${utilityCompany.name}`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId: parentCompanyId,
        metadata: {
          utilityCompanyId,
          utilityType: utilityCompany.type,
          multiAssign: true,
        },
      });

      return res.status(200).json({
        success: true,
        data: formattedUser,
        message: "Service provider admin assigned to this company",
      });
    }

    const { name, email, password, phone } = parsed.data;
    const loginEnabled = parsed.data.loginEnabled ?? true;
    const normalizedEmail = email!.toLowerCase();

    const existingUser = await prisma.user.findUnique({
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

    if (existingUser) {
      // Same parent UTILITY_ADMIN → multi-assign rather than reject
      if (
        existingUser.role === UserRole.UTILITY_ADMIN &&
        existingUser.companyId === parentCompanyId &&
        !existingUser.isDeleted
      ) {
        const alreadyAssigned =
          existingUser.utilityCompanyId === utilityCompanyId ||
          (existingUser.utilityCompanyIds ?? []).includes(utilityCompanyId);
        if (alreadyAssigned) {
          return res.status(400).json({
            success: false,
            error: "User is already assigned to this service provider",
          });
        }

        const updated = await assignUserToUtilityCompany(
          existingUser.id,
          utilityCompanyId,
        );
        return res.status(200).json({
          success: true,
          data: formatUtilityUser(updated!),
          message: "Existing service provider admin assigned to this company",
        });
      }

      return res.status(400).json({
        success: false,
        error: "Email already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(password!, 10);

    const user = await prisma.user.create({
      data: {
        name: name!,
        email: normalizedEmail,
        password: hashedPassword,
        role: UserRole.UTILITY_ADMIN,
        phone: phone?.trim() || null,
        isActive: loginEnabled,
        companyId: parentCompanyId,
        utilityCompanyId,
        utilityCompanyIds: [utilityCompanyId],
      },
      select: utilityUserListSelect,
    });

    const formattedUser = formatUtilityUser(user);

    await createAuditLog({
      action: "CREATE",
      entityType: "USER",
      entityId: user.id,
      newData: {
        ...formattedUser,
        utilityCompanyId,
        utilityCompanyName: utilityCompany.name,
      },
      description: `Created utility admin for ${utilityCompany.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: parentCompanyId,
      metadata: {
        utilityCompanyId,
        utilityType: utilityCompany.type,
        newUserRole: UserRole.UTILITY_ADMIN,
      },
    });

    return res.status(201).json({
      success: true,
      data: formattedUser,
      message: "Service provider user created successfully",
    });
  } catch (error) {
    logger.error("Error creating utility company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create service provider user",
    });
  }
};

/** PUT /admin/utility-companies/:utilityCompanyId/users/:userId */
export const updateUtilityCompanyUser = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId, userId } = req.params;
    const utilityCompany = await assertUtilityCompanyInParent(
      utilityCompanyId,
      parentCompanyId,
      res,
    );
    if (!utilityCompany) return;

    const parsed = utilityUserUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        ...usersAssignedToUtilityWhere(utilityCompanyId, parentCompanyId),
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    const body = parsed.data;

    if (body.email !== undefined && body.email.toLowerCase() !== user.email) {
      const taken = await prisma.user.findFirst({
        where: { email: body.email.toLowerCase(), id: { not: userId } },
      });
      if (taken) {
        return res.status(400).json({
          success: false,
          error: "Email already in use",
        });
      }
    }

    let hashedPassword: string | undefined;
    if (body.password) {
      hashedPassword = await bcrypt.hash(body.password, 10);
    }

    const loginEnabled = resolveUtilityUserLoginEnabled(body);

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(body.name !== undefined && { name: body.name }),
        ...(body.email !== undefined && {
          email: body.email.toLowerCase(),
        }),
        ...(body.phone !== undefined && {
          phone: body.phone?.trim() || null,
        }),
        ...(loginEnabled !== undefined && { isActive: loginEnabled }),
        ...(hashedPassword && { password: hashedPassword }),
      },
      select: utilityUserListSelect,
    });

    if (hashedPassword || loginEnabled === false) {
      await blacklistAllUserTokens(userId);
    }

    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: userId,
      oldData: user,
      newData: formatUtilityUser(updatedUser),
      description: `Updated utility user: ${user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: parentCompanyId,
      metadata: { utilityCompanyId },
    });

    return res.status(200).json({
      success: true,
      data: formatUtilityUser(updatedUser),
      message: "Service provider user updated successfully",
    });
  } catch (error) {
    logger.error("Error updating utility company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update service provider user",
    });
  }
};

/** DELETE /admin/utility-companies/:utilityCompanyId/users/:userId */
export const deleteUtilityCompanyUser = async (req: Request, res: Response) => {
  try {
    const parentCompanyId = getCompanyIdOrRespond(req, res);
    if (!parentCompanyId) return;

    const { utilityCompanyId, userId } = req.params;
    const utilityCompany = await assertUtilityCompanyInParent(
      utilityCompanyId,
      parentCompanyId,
      res,
    );
    if (!utilityCompany) return;

    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        ...usersAssignedToUtilityWhere(utilityCompanyId, parentCompanyId),
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    await unassignUserFromUtilityCompany(userId, utilityCompanyId);

    await createAuditLog({
      action: "DELETE",
      entityType: "USER",
      entityId: userId,
      oldData: user,
      description: `Removed utility user ${user.name} from ${utilityCompany.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: parentCompanyId,
      metadata: { utilityCompanyId },
    });

    return res.status(200).json({
      success: true,
      message: "Service provider user removed successfully",
    });
  } catch (error) {
    logger.error("Error deleting utility company user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to remove service provider user",
    });
  }
};
