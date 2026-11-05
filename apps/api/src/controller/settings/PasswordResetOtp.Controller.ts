import { Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import prisma from "@/lib/prisma";
import Logger from "@/utils/logger";
import { AuthRequest } from "@/middlewares/auth";
import { createOTP, validateOTP, markOTPAsUsed } from "@/services/otpService";
import { sendOtpCode } from "@/services/otp-delivery.service";
import { blacklistAllUserTokens } from "@/lib/token-blacklist";

const newPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters long")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character")
  .max(100, "Password is too long");

const confirmSchema = z
  .object({
    otp: z
      .string()
      .length(6, "OTP must be 6 digits")
      .regex(/^\d+$/, "OTP must contain only numbers"),
    newPassword: newPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New passwords do not match",
    path: ["confirmPassword"],
  });

/**
 * POST /api/v1/settings/password/request-otp
 * Authenticated user requests OTP for password change.
 */
export const requestPasswordResetOtp = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        companyId: true,
        role: true,
        isActive: true,
        isDeleted: true,
      },
    });

    if (!user || user.isDeleted || !user.isActive) {
      return res.status(403).json({
        success: false,
        error: "User account is inactive",
        code: "USER_INACTIVE",
      });
    }

    try {
      const { otp, expiresAt } = await createOTP(
        user.email,
        user.id,
        "password_reset",
      );

      const delivery = await sendOtpCode({
        user,
        otp,
        purpose: "password_reset",
        requireDelivery: true,
      });

      if (!delivery.ok) {
        return res.status(503).json({
          success: false,
          error: delivery.error,
          code: "OTP_DELIVERY_UNAVAILABLE",
          data: {
            emailConfigured: delivery.emailConfigured,
            whatsappConfigured: delivery.whatsappConfigured,
          },
        });
      }

      return res.status(200).json({
        success: true,
        message: `Verification code sent via ${delivery.channel === "whatsapp" ? "WhatsApp" : "email"}.`,
        data: {
          otpSent: true,
          channel: delivery.channel,
          maskedDestination: delivery.maskedDestination,
          expiresAt: expiresAt.toISOString(),
        },
      });
    } catch (otpError: unknown) {
      const message =
        otpError instanceof Error ? otpError.message : String(otpError);
      if (message.startsWith("OTP_RATE_LIMIT_EXCEEDED:")) {
        const retryAfter = parseInt(message.split(":")[1], 10) || 900;
        return res.status(429).json({
          success: false,
          error: "Too many OTP requests. Please try again later.",
          code: "OTP_RATE_LIMIT_EXCEEDED",
          retryAfter,
        });
      }
      throw otpError;
    }
  } catch (error) {
    Logger.error("Failed to request password reset OTP", error);
    return res.status(500).json({
      success: false,
      error: "Failed to send verification code. Please try again.",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/v1/settings/password/confirm
 * Verify OTP and set new password.
 */
export const confirmPasswordResetWithOtp = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const validation = confirmSchema.safeParse(req.body);
    if (!validation.success) {
      const first = validation.error.issues[0];
      return res.status(400).json({
        success: false,
        error: first?.message || "Validation failed",
        details: validation.error.format(),
        code: "VALIDATION_ERROR",
      });
    }

    const { otp, newPassword } = validation.data;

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

    if (!user || user.isDeleted || !user.isActive) {
      return res.status(403).json({
        success: false,
        error: "User account is inactive",
        code: "USER_INACTIVE",
      });
    }

    const otpValidation = await validateOTP(user.email, otp, "password_reset");
    if (!otpValidation.valid) {
      return res.status(401).json({
        success: false,
        error: otpValidation.error || "Invalid OTP",
        code: "INVALID_OTP",
      });
    }

    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      return res.status(400).json({
        success: false,
        error: "New password must be different from current password",
        code: "SAME_PASSWORD",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    if (otpValidation.loginOTP) {
      await markOTPAsUsed(otpValidation.loginOTP.id);
    }

    // Revoke other sessions; current cookie remains until client refreshes
    await blacklistAllUserTokens(userId).catch((err) => {
      Logger.error("Failed to blacklist tokens after password reset", err);
    });

    Logger.info(`Password reset (OTP) successful for user: ${user.email}`);

    return res.status(200).json({
      success: true,
      message: "Password updated successfully",
      data: { updatedAt: new Date().toISOString() },
    });
  } catch (error) {
    Logger.error("Failed to confirm password reset", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update password. Please try again.",
      code: "INTERNAL_ERROR",
    });
  }
};
