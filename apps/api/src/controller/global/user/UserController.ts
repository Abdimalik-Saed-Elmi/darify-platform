import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import { z } from "zod";
import { nextSession } from "@/lib/token-blacklist";
import { EMAIL_ALREADY_REGISTERED, isLoginEmailTaken } from "@/lib/login-email";
import { usePostgres } from "@/lib/db-provider";
import { UserRole } from "@prisma/client";
import { createAuditLog } from "../audit/AuditLogController";
import { passwordSchema } from "@/lib/password-rules";
import { isLocked } from "@/lib/sign-in-lock";
import { answeredLastAdministrator, keepAnAdministrator } from "@/platform/access/last-administrator";
import { RESET_OWN_APP, RESET_TARGET_SELECT, resetApp } from "@/platform/authenticator-app/app-reset";

// Define custom interface for authenticated requests
interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

// User validation schema
export const userSchema = z.object({
  // A login's address is stored as sign-in looks it up: lower case, no outer spaces.
  email: z.string().email().toLowerCase(),
  password: passwordSchema,
  name: z.string().min(2),
  role: z.nativeEnum(UserRole),
  phone: z.string().optional(),
  companyId: z.string().optional(),
  isActive: z.boolean().default(true),
});

export const createUser = async (req: Request, res: Response) => {
  if (!req.body || Object.keys(req.body).length === 0) {
    return res
      .status(400)
      .json({ success: false, error: "User information required" });
  }

  const validation = userSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      success: false,
      errors: validation.error.format(),
    });
  }

  const { password, ...userData } = validation.data;

  try {
    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: userData.email },
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: "User with this email already exists",
      });
    }

    // Hash password and create user
    const hashedPassword = await bcrypt.hash(password, 10);
    // Platform-only: global admins are created via this route (GLOBAL_ADMIN role).
    // Company tenant users must use POST /api/v1/admin/users (ADMIN auth).
    let newUser;
    try {
      newUser = await prisma.user.create({
        data: {
          ...userData,
          password: hashedPassword,
          role: UserRole.GLOBAL_ADMIN,
        },
      });
    } catch (e) {
      // Another request registered the address between the check above and this write.
      if (isLoginEmailTaken(e)) return res.status(400).json({ success: false, error: "User with this email already exists" });
      throw e;
    }

    // Create audit log for user creation
    await createAuditLog({
      action: "CREATE",
      entityType: "USER",
      entityId: newUser.id,
      newData: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
        phone: newUser.phone,
        companyId: newUser.companyId,
        isActive: newUser.isActive,
      },
      description: `Created new global admin user: ${newUser.name} (${newUser.email})`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
      metadata: {
        createdUserName: newUser.name,
        createdUserEmail: newUser.email,
        createdUserRole: newUser.role,
        isGlobalAdmin: true,
      },
    });

    // Remove password from response
    const { password: _, ...userResponse } = newUser;

    return res.status(201).json({
      success: true,
      data: userResponse,
      message: "User created successfully",
    });
  } catch (error) {
    console.error("Error creating user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create user",
    });
  }
};

// Get all users
export const getAllUsers = async (req: Request, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      where: {
        role: { equals: UserRole.GLOBAL_ADMIN },
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        phone: true,
        isActive: true,
        lastLogin: true,
        companyId: true,
        company: {
          select: {
            name: true,
          },
        },
        createdAt: true,
        updatedAt: true,
      },
    });

    return res.status(200).json({
      success: true,
      data: users,
    });
  } catch (error) {
    console.error("Error fetching users:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch users",
    });
  }
};

// Get user by ID
export const getUserById = async (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        phone: true,
        isActive: true,
        lastLogin: true,
        companyId: true,
        company: {
          select: {
            name: true,
          },
        },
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
    console.error("Error fetching user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch user",
    });
  }
};

// Update user
export const updateUser = async (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    // A deleted login is not there to change.
    const user = await prisma.user.findFirst({
      where: { id, isDeleted: false },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found",
      });
    }

    // Validate request body
    const validation = userSchema.partial().safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        errors: validation.error.format(),
      });
    }

    /*
     * WHAT PLATFORM STAFF MAY CHANGE HERE: the name, the phone, whether the login may sign in, its password, and its
     * address (kept on purpose, unique among live logins). NOT its role and NOT its Company: there is no path that moves
     * a login between Companies or between kinds of login, so a request that asks for either is refused, and one that
     * repeats the values the login already has (a form sending the whole record) changes nothing.
     */
    const { role: askedRole, companyId: askedCompanyId, ...updateData } = validation.data;
    if (askedRole !== undefined && askedRole !== user.role) {
      return res.status(400).json({ success: false, error: "A login's role cannot be changed here", code: "LOGIN_ROLE_FIXED" });
    }
    if (askedCompanyId !== undefined && askedCompanyId !== (user.companyId ?? undefined)) {
      return res.status(400).json({ success: false, error: "A login cannot be moved to another company", code: "LOGIN_COMPANY_FIXED" });
    }

    /*
     * THE ADDRESS IS LOWER-CASED HERE, which it was not, and this route is where the mixed-case rows
     * came from. `userSchema` carries `email`, the whole validated body is handed to Prisma as
     * `data`, and `User.email` is a plain `@unique` column - so platform staff typing
     * `Ahmed@WaterCo.test` stored exactly that, and `ahmed@waterco.test` could then exist beside it as
     * a SECOND login. Found 23 November 2026 by a reviewer checking a claim I had made about which
     * routes write an address; my own sweep missed this one because no literal `email` key appears
     * here at all.
     *
     * NOT REFUSED, unlike the two company-facing routes. This is GLOBAL_ADMIN - platform staff, who
     * can already do nearly anything, and who are the only actor able to press the invitation button
     * this family of items is about. Whether platform staff should be able to move a login address at
     * all is a question for the owner, and it is in his report rather than decided here.
     */
    if (updateData.email !== undefined) {
      updateData.email = String(updateData.email).trim().toLowerCase();
      // Unique among live logins: an address another login holds is refused, as when a login is made.
      if (updateData.email !== String(user.email).toLowerCase()) {
        const holder = await prisma.user.findFirst({ where: { email: updateData.email, isDeleted: false, id: { not: id } }, select: { id: true } });
        if (holder) return res.status(400).json({ success: false, error: EMAIL_ALREADY_REGISTERED });
      }
    }

    // Check if password is being changed
    const isPasswordChange = !!updateData.password;
    const switchedOff = updateData.isActive === false && user.isActive;
    if (switchedOff && id === req.user?.id) {
      return res.status(400).json({ success: false, error: "You cannot deactivate your own account" });
    }

    // Hash password if provided
    if (updateData.password) {
      updateData.password = await bcrypt.hash(updateData.password, 10);
    }

    // Update user. A new password, or the login switched off, ends every session it had, in this same write. Switching
    // off a platform administrator counts the others first, under the same lock as a delete; switching off a Company's
    // administrator keeps one active unless the Company is switched off (src/platform/access/last-administrator.ts).
    let updatedUser;
    try {
    updatedUser = await prisma.$transaction(async (tx) => {
    if (switchedOff && user.role === UserRole.GLOBAL_ADMIN) {
      await lockPlatformAdmins(tx);
      if (await isLastPlatformAdmin(tx, id)) throw new PlatformUserDeleteRefused("LAST_PLATFORM_ADMIN", LAST_ADMIN, 409);
    }
    await keepAnAdministrator(tx, id, { isActive: updateData.isActive }, "platform");
    return tx.user.update({
      where: { id },
      data: {
        ...updateData,
        ...((isPasswordChange || switchedOff) && { sessionVersion: await nextSession(tx, id) }),
        // A new password unlocks the login.
        ...(isPasswordChange && { failedSignIns: 0, signInLockedUntil: null }),
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        phone: true,
        isActive: true,
        lastLogin: true,
        companyId: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    });
    } catch (e) {
      // Another request took the address between the check above and this write.
      if (isLoginEmailTaken(e)) return res.status(400).json({ success: false, error: EMAIL_ALREADY_REGISTERED });
      if (e instanceof PlatformUserDeleteRefused) return res.status(e.status).json({ success: false, error: e.message, code: e.code });
      if (answeredLastAdministrator(e, res)) return;
      throw e;
    }

    // Create audit log for user update
    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: id,
      oldData: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        isActive: user.isActive,
        companyId: user.companyId,
      },
      newData: updatedUser,
      description: `Updated user: ${user.name} (${user.email})`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
      metadata: {
        updatedUserName: user.name,
        updatedUserEmail: user.email,
        changes: updateData,
        updatedFields: Object.keys(updateData),
      },
    });

    return res.status(200).json({
      success: true,
      data: updatedUser,
    });
  } catch (error) {
    console.error("Error updating user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update user",
    });
  }
};

export class PlatformUserDeleteRefused extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "LAST_PLATFORM_ADMIN",
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "PlatformUserDeleteRefused";
  }
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
const LAST_ADMIN = "This is the last platform administrator, so it cannot be switched off";

/** On PostgreSQL, one change to the platform's administrators at a time: a delete or a switch-off counts, then writes. */
async function lockPlatformAdmins(tx: Tx): Promise<void> {
  if (!usePostgres) return;
  await (tx as unknown as { $executeRawUnsafe: (q: string) => Promise<number> }).$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('sukaan:platform-admins'))");
}

/** No other live platform administrator who may sign in. */
async function isLastPlatformAdmin(tx: Tx, id: string): Promise<boolean> {
  return (await tx.user.count({ where: { role: UserRole.GLOBAL_ADMIN, isDeleted: false, isActive: true, id: { not: id } } })) === 0;
}

/**
 * Delete a login: a SOFT delete. The row stays (who uploaded a Document, who recorded a payment, the audit trail all
 * still name it); it is marked deleted and switched off, so it can no longer sign in and every token it holds is
 * refused.
 *
 * Three guards: nobody deletes their own login here, a Company that is switched on keeps one active administrator
 * (src/platform/access/last-administrator.ts), and the last live platform administrator is never deleted. The
 * count and the delete are one transaction; on PostgreSQL it takes a lock first, so two administrators deleting each
 * other at the same moment cannot both pass the count.
 */
export async function softDeletePlatformUser(id: string) {
  return prisma.$transaction(async (tx) => {
    await lockPlatformAdmins(tx);
    const user = await tx.user.findFirst({ where: { id, isDeleted: false } });
    if (!user) throw new PlatformUserDeleteRefused("NOT_FOUND", "User not found", 404);
    if (user.role === UserRole.GLOBAL_ADMIN && (await isLastPlatformAdmin(tx, id))) {
      throw new PlatformUserDeleteRefused("LAST_PLATFORM_ADMIN", "This is the last platform administrator, so it cannot be deleted", 409);
    }
    await keepAnAdministrator(tx, id, { isDeleted: true }, "platform");
    await tx.user.update({ where: { id }, data: { isDeleted: true, isActive: false } });
    return user;
  });
}

// Delete user
export const deleteUser = async (req: Request, res: Response) => {
  const { id } = req.params;

  if (id === req.user?.id) {
    return res.status(400).json({ success: false, error: "You cannot delete your own account" });
  }

  try {
    let user;
    try {
      user = await softDeletePlatformUser(id);
    } catch (e) {
      if (e instanceof PlatformUserDeleteRefused) {
        return res.status(e.status).json({ success: false, error: e.message, ...(e.code !== "NOT_FOUND" && { code: e.code }) });
      }
      if (answeredLastAdministrator(e, res)) return;
      throw e;
    }

    // Create audit log for user deletion
    await createAuditLog({
      action: "DELETE",
      entityType: "USER",
      entityId: id,
      oldData: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        isActive: user.isActive,
        companyId: user.companyId,
      },
      newData: null,
      description: `Deleted user: ${user.name} (${user.email})`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
      metadata: {
        deletedUserName: user.name,
        deletedUserEmail: user.email,
        deletedUserRole: user.role,
      },
    });

    return res.status(200).json({
      success: true,
      message: "User deleted successfully",
    });
  } catch (error) {
    console.error("Error deleting user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete user",
    });
  }
};

/**
 * POST /api/v1/global/user/unlock/:id
 * Ends the lock after wrong passwords (src/lib/sign-in-lock.ts) of any live login, the platform's or a Company's, and
 * its count of wrong tries. Its sessions are not touched.
 */
export const unlockUser = async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const user = await prisma.user.findFirst({
      where: { id, isDeleted: false },
      select: { id: true, email: true, name: true, companyId: true, failedSignIns: true, signInLockedUntil: true },
    });
    if (!user) return res.status(404).json({ success: false, error: "User not found" });
    const wasLocked = isLocked(user);
    await prisma.user.update({ where: { id }, data: { failedSignIns: 0, signInLockedUntil: null } });
    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: id,
      oldData: { failedSignIns: user.failedSignIns ?? 0, signInLockedUntil: user.signInLockedUntil ?? null },
      newData: { failedSignIns: 0, signInLockedUntil: null },
      description: `Unlocked sign-in for ${user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: user.companyId ?? undefined,
      metadata: { wasLocked },
    });
    return res.status(200).json({
      success: true,
      data: { id, wasLocked },
      message: wasLocked ? "Sign-in unlocked" : "Sign-in was not locked; the count of wrong tries is cleared",
    });
  } catch (error) {
    console.error("Error unlocking user sign-in:", error);
    return res.status(500).json({ success: false, error: "Failed to unlock sign-in" });
  }
};

/**
 * POST /api/v1/global/user/reset-app/:id
 * A lost phone: resets the authenticator app of a login of the platform's, never one's own, and ends its sessions
 * (src/platform/authenticator-app/app-reset.ts). A Company's logins are their administrators' to reset.
 */
export const resetUserApp = async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    if (id === req.user?.id) return res.status(403).json({ success: false, error: RESET_OWN_APP, code: "RESET_OWN_APP" });
    const user = await prisma.user.findFirst({ where: { id, isDeleted: false, role: UserRole.GLOBAL_ADMIN }, select: RESET_TARGET_SELECT });
    if (!user) return res.status(404).json({ success: false, error: "User not found" });
    const done = await resetApp(req, user);
    return res.status(200).json({
      success: true,
      data: done,
      message: done.hadApp ? "The authenticator app is reset; the login sets up a new one at its next sign-in" : "The login had no authenticator app; its sessions are ended",
    });
  } catch (error) {
    console.error("Error resetting a login's app:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ success: false, error: "Failed to reset the authenticator app" });
  }
};

// Toggle user active status
export const toggleUserActiveStatus = async (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    const user = await prisma.user.findUnique({
      where: { id },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found",
      });
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: {
        isActive: !user.isActive,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
      },
    });

    return res.status(200).json({
      success: true,
      data: updatedUser,
    });
  } catch (error) {
    console.error("Error toggling user active status:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to toggle user active status",
    });
  }
};

// Change user role
export const changeUserRole = async (req: Request, res: Response) => {
  const { id } = req.params;
  const { role } = req.body;

  if (!role || !Object.values(UserRole).includes(role)) {
    return res.status(400).json({
      success: false,
      error: "Valid role is required",
    });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found",
      });
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: { role },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
      },
    });

    return res.status(200).json({
      success: true,
      data: updatedUser,
    });
  } catch (error) {
    console.error("Error changing user role:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to change user role",
    });
  }
};
