import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import prisma from "@/lib/prisma";
import Logger from "@/utils/logger";
import { AuthRequest } from "@/middlewares/auth";

// Password validation schema
const resetPasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string()
    .min(8, "Password must be at least 8 characters long")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter")
    .regex(/[0-9]/, "Password must contain at least one number")
    .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character")
    .max(100, "Password is too long"),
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

    // Verify current password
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
      },
    });

    Logger.info(`Password reset successful for user: ${user.email}`);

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

