import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { StaffRole, UserRole } from "@prisma/client";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
// The Q4-14 Person identity port. This file is unmapped (no area), so it is listed as a caller by
// name in src/architecture/ruled-edges.ts (R5-P-3).
import { loginIdentityChanged } from "@/areas/core/person-identity.port";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = req.user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: "Company ID required" });
    return null;
  }
  return companyId;
};

/**
 * Get all users for a specific branch
 */
export const getBranchUsers = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { branchId } = req.params;

    // Verify branch exists and belongs to company
    const branch = await prisma.building.findFirst({
      where: {
        id: branchId,
        companyId,
        isDeleted: false,
      },
    });

    if (!branch) {
      return res.status(404).json({
        success: false,
        error: "Branch not found",
      });
    }

    const users = await prisma.user.findMany({
      where: {
        companyId,
        isDeleted: false,
        staffAssignments: {
          some: {
            buildingId: branchId,
            isActive: true,
            isDeleted: false,
          },
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        isActive: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const grouped = {
      admin: users.filter((u) => u.role === UserRole.ADMIN),
      manager: users.filter((u) => u.role === UserRole.MANAGER),
      propertyOwner: users.filter((u) => u.role === UserRole.PROPERTY_OWNER),
    };

    return res.status(200).json({
      success: true,
      data: {
        branch: {
          id: branch.id,
          name: branch.name,
        },
        users,
        summary: {
          total: users.length,
          active: users.filter((u) => u.isActive).length,
          byRole: grouped,
        },
      },
    });
  } catch (error) {
    logger.error("Error fetching branch users:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch branch users",
    });
  }
};

/**
 * Create new user for branch
 */
export const createBranchUser = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { branchId } = req.params;
    const { name, email, password, role, phone } = req.body;

    // Validate required fields
    if (!name || !email || !password || !role) {
      return res.status(400).json({
        success: false,
        error: "Name, email, password, and role are required",
      });
    }

    // Validate role
    const validRoles: UserRole[] = [
      UserRole.ADMIN,
      UserRole.MANAGER,
      UserRole.PROPERTY_OWNER,
    ];
    if (!validRoles.includes(role as UserRole)) {
      return res.status(400).json({
        success: false,
        error: `Invalid role. Must be one of: ${validRoles.join(", ")}`,
      });
    }

    // Verify branch exists and belongs to company
    const branch = await prisma.building.findFirst({
      where: {
        id: branchId,
        companyId,
        isDeleted: false,
      },
    });

    if (!branch) {
      return res.status(404).json({
        success: false,
        error: "Branch not found",
      });
    }

    // Check if email already exists
    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: "Email already registered",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name,
          email,
          password: hashedPassword,
          role: role as UserRole,
          phone: phone || null,
          isActive: true,
          companyId,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          phone: true,
          isActive: true,
          createdAt: true,
        },
      });
      if (role === UserRole.MANAGER) {
        await tx.staffAssignment.create({
          data: {
            companyId,
            userId: created.id,
            buildingId: branchId,
            role: StaffRole.MANAGER,
          },
        });
      }
      await loginIdentityChanged(tx, created.id);
      return created;
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "USER",
      entityId: user.id,
      newData: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        companyId,
        ...(role === UserRole.MANAGER ? { staffBuildingId: branchId } : {}),
      },
      description: `Created ${role} user for branch: ${branch.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: {
        buildingId: branchId,
        branchName: branch.name,
        newUserRole: role,
        staffAssignmentCreated: role === UserRole.MANAGER,
      },
    });

    return res.status(201).json({
      success: true,
      data: user,
      message: `${role} user created successfully for branch: ${branch.name}`,
    });
  } catch (error) {
    logger.error("Error creating branch user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create branch user",
    });
  }
};

/**
 * Update branch user
 */
export const updateBranchUser = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { branchId, userId } = req.params;
    const { name, phone, role, isActive } = req.body;

    // Verify branch exists
    const branch = await prisma.building.findFirst({
      where: {
        id: branchId,
        companyId,
        isDeleted: false,
      },
    });

    if (!branch) {
      return res.status(404).json({
        success: false,
        error: "Branch not found",
      });
    }

    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        companyId,
        isDeleted: false,
        staffAssignments: {
          some: {
            buildingId: branchId,
            isActive: true,
            isDeleted: false,
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found in this branch",
      });
    }

    // Validate role if provided
    if (role) {
      const validRoles: UserRole[] = [
        UserRole.ADMIN,
        UserRole.MANAGER,
        UserRole.PROPERTY_OWNER,
      ];
      if (!validRoles.includes(role as UserRole)) {
        return res.status(400).json({
          success: false,
          error: `Invalid role. Must be one of: ${validRoles.join(", ")}`,
        });
      }
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(name && { name }),
        ...(phone !== undefined && { phone }),
        ...(role && { role: role as UserRole }),
        ...(isActive !== undefined && { isActive }),
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    await loginIdentityChanged(prisma, userId);

    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: userId,
      oldData: user,
      newData: updatedUser,
      description: `Updated user in branch: ${branch.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: {
        branchId,
        branchName: branch.name,
        updatedFields: Object.keys(req.body),
      },
    });

    return res.status(200).json({
      success: true,
      data: updatedUser,
      message: "User updated successfully",
    });
  } catch (error) {
    logger.error("Error updating branch user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update branch user",
    });
  }
};

/**
 * Delete branch user (soft delete)
 */
export const deleteBranchUser = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { branchId, userId } = req.params;

    // Verify branch exists
    const branch = await prisma.building.findFirst({
      where: {
        id: branchId,
        companyId,
        isDeleted: false,
      },
    });

    if (!branch) {
      return res.status(404).json({
        success: false,
        error: "Branch not found",
      });
    }

    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        companyId,
        isDeleted: false,
        staffAssignments: {
          some: {
            buildingId: branchId,
            isActive: true,
            isDeleted: false,
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found in this branch",
      });
    }

    const deletedUser = await prisma.user.update({
      where: { id: userId },
      data: { isDeleted: true },
    });
    await loginIdentityChanged(prisma, userId);

    await createAuditLog({
      action: "DELETE",
      entityType: "USER",
      entityId: userId,
      oldData: user,
      description: `Deleted user from branch: ${branch.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: {
        buildingId: branchId,
        branchName: branch.name,
        deletedUserName: user.name,
        deletedUserRole: user.role,
      },
    });

    return res.status(200).json({
      success: true,
      message: "User deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting branch user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete branch user",
    });
  }
};

/**
 * Get user by ID
 */
export const getBranchUserById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { branchId, userId } = req.params;

    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        companyId,
        isDeleted: false,
        staffAssignments: {
          some: {
            buildingId: branchId,
            isActive: true,
            isDeleted: false,
          },
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        isActive: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: user,
    });
  } catch (error) {
    logger.error("Error fetching branch user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch branch user",
    });
  }
};
