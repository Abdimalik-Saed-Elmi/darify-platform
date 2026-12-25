import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { StaffRole, UserRole } from "@prisma/client";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { EMAIL_ALREADY_REGISTERED, isLoginEmailTaken } from "@/lib/login-email";
import { nextSession } from "@/lib/token-blacklist";
import { roleChangeEndsSessions } from "@/platform/authenticator-app/app-store";
import { answeredLastAdministrator, keepAnAdministrator } from "@/platform/access/last-administrator";
import { passwordProblem } from "@/lib/password-rules";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/** `isActive` as a form may send it: true or false, or the words "true" and "false". Anything else is refused. */
function activeFlag(value: unknown): boolean | undefined | "refused" {
  if (value === undefined) return undefined;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return "refused";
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
    const { name, password, role, phone } = req.body;
    // A login's address is stored as sign-in looks it up: lower case, no outer spaces.
    const email = String(req.body.email ?? "").trim().toLowerCase();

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

    const passwordRefusal = passwordProblem(password);
    if (passwordRefusal) return res.status(400).json({ success: false, error: passwordRefusal });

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

    let user;
    try {
    user = await prisma.$transaction(async (tx) => {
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
      return created;
    });
    } catch (e) {
      // Another request registered the address between the check above and this write.
      if (isLoginEmailTaken(e)) return res.status(400).json({ success: false, error: EMAIL_ALREADY_REGISTERED });
      throw e;
    }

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
    const { name, phone, role } = req.body;
    const isActive = activeFlag(req.body.isActive);
    if (isActive === "refused") {
      return res.status(400).json({ success: false, error: "isActive must be true or false" });
    }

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

    const updatedUser = await prisma.$transaction(async (tx) => {
      await keepAnAdministrator(tx, userId, { role: role ? String(role) : undefined, isActive });
      return tx.user.update({
        // Only while the role is still the one read above, which decides below whether the sessions end.
        where: { id: userId, role: user.role },
        data: {
          ...(name && { name }),
          ...(phone !== undefined && { phone }),
          ...(role && { role: role as UserRole }),
          ...(isActive !== undefined && { isActive }),
          // Switched off, or given or taken a role that must use the authenticator app, the login's sessions end:
          // switching it on again does not bring them back.
          ...((isActive === false || roleChangeEndsSessions(user.role, role ? String(role) : undefined)) && { sessionVersion: await nextSession(tx, userId) }),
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
    });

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
    if (answeredLastAdministrator(error, res)) return;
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

    // The login and the Buildings it was given end together: a deleted login holds no live staff assignment.
    await prisma.$transaction(async (tx) => {
      await keepAnAdministrator(tx, userId, { isDeleted: true });
      await tx.user.update({
        where: { id: userId },
        data: { isDeleted: true },
      });
      await tx.staffAssignment.updateMany({
        where: { userId, companyId, isDeleted: false },
        data: { isDeleted: true, isActive: false, endedAt: new Date() },
      });
    });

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
    if (answeredLastAdministrator(error, res)) return;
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
