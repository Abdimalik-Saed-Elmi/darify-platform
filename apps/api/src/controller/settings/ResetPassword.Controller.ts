import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { newPasswordSchema } from "@/lib/password-rules";
import prisma from "@/lib/prisma";
import { nextSession } from "@/lib/token-blacklist";
import Logger from "@/utils/logger";
import { AuthRequest } from "@/middlewares/auth";
import { SIGN_IN_REFUSED, giveBack, spendTry } from "@/lib/sign-in-lock";
import { auditOwnPasswordChange } from "./password-change-audit";

// Password validation schema
const resetPasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: newPasswordSchema,
  confirmPassword: z.string().min(1, "Please confirm your new password"),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: "New passwords do not match",
  path: ["confirmPassword"],
});

/**
 * Reset password for authenticated user
 * Requires current password verification
 */
export const resetPassword = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    // Validate request body
    const validation = resetPasswordSchema.safeParse(req.body);
    if (!validation.success) {
      // Extract first error message for better UX
      const issues = validation.error.issues;
      const firstError = issues[0];
      let errorMessage = firstError?.message || "Validation failed";
      
      // Format field-specific errors
      if (firstError?.path && firstError.path.length > 0) {
        const field = String(firstError.path[0]);
        errorMessage = `${field === 'newPassword' ? 'New password' : field === 'confirmPassword' ? 'Confirm password' : field}: ${errorMessage}`;
      }
      
      return res.status(400).json({
        success: false,
        error: errorMessage,
        details: validation.error.format(),
        errors: issues.map(err => ({
          field: err.path.join('.'),
          message: err.message
        })),
        code: "VALIDATION_ERROR",
      });
    }

    const { currentPassword, newPassword } = validation.data;

    // Get user with password
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        password: true,
        isActive: true,
        isDeleted: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found",
        code: "USER_NOT_FOUND",
      });
    }

    // Check if user is active
    if (!user.isActive || user.isDeleted) {
      return res.status(403).json({
        success: false,
        error: "User account is inactive or deleted",
        code: "USER_INACTIVE",
      });
    }

    // The current password is a password try of the login like a sign-in's: spent before it is compared, and none is
    // compared while the login is locked (src/lib/sign-in-lock.ts).
    const spent = await spendTry(prisma, userId);
    if (!spent) {
      return res.status(423).json({
        success: false,
        error: SIGN_IN_REFUSED,
        code: "LOGIN_LOCKED",
      });
    }
    const isCurrentPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password
    );

    if (!isCurrentPasswordValid) {
      return res.status(401).json({
        success: false,
        error: "Current password is incorrect",
        code: "INVALID_CURRENT_PASSWORD",
      });
    }
    await giveBack(prisma, userId, spent);

    // Check if new password is the same as current password
    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      return res.status(400).json({
        success: false,
        error: "New password must be different from current password",
        code: "SAME_PASSWORD",
      });
    }

    // Hash new password
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(newPassword, saltRounds);

    // Update user password
    await prisma.user.update({
      where: { id: userId },
      data: {
        password: hashedPassword,
        updatedAt: new Date(),
        // Every session of the login ends with the old password, this one included.
        sessionVersion: await nextSession(prisma, userId),
        // A password set unlocks the login.
        failedSignIns: 0,
        signInLockedUntil: null,
      },
    });

    Logger.info(`Password reset successful for user: ${user.email}`);
    await auditOwnPasswordChange(req, "current password");

    return res.status(200).json({
      success: true,
      message: "Password updated successfully",
      data: {
        updatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    Logger.error("Failed to reset password", error);
    return res.status(500).json({
      success: false,
      error: "Failed to reset password. Please try again.",
      code: "INTERNAL_ERROR",
    });
  }
};

