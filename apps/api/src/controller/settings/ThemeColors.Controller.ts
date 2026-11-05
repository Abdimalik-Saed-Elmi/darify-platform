import { Response } from "express";
import { AuthRequest } from "@/middlewares/auth";
import prisma from "@/lib/prisma";
import Logger from "@/utils/logger";
import { UserRole } from "@prisma/client";
import { z } from "zod";

// Helper function to check if user is admin
const isAdmin = (role: UserRole): boolean => {
  const adminRoles: UserRole[] = [
    UserRole.GLOBAL_ADMIN,
    UserRole.ADMIN,
  ];
  return adminRoles.includes(role);
};

// Validation schema for theme colors
const themeColorsSchema = z.object({
  primaryColor: z
    .union([
      z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Primary color must be a valid hex color (e.g., #2563eb)"),
      z.null(),
    ])
    .optional(),
  secondaryColor: z
    .union([
      z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Secondary color must be a valid hex color (e.g., #0ea5e9)"),
      z.null(),
    ])
    .optional(),
});

/**
 * Update company theme colors
 * Only admins can update theme colors
 */
export const updateThemeColors = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const userRole = req.user?.role;
    const companyId = req.user?.companyId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    // Check if user is admin
    if (!userRole || !isAdmin(userRole)) {
      return res.status(403).json({
        success: false,
        error: "Only administrators can update theme colors",
        code: "INSUFFICIENT_PERMISSIONS",
      });
    }

    // Get company ID - GLOBAL_ADMIN can specify companyId in body, others use their own company
    let targetCompanyId = companyId;
    if (userRole === UserRole.GLOBAL_ADMIN && req.body.companyId) {
      targetCompanyId = req.body.companyId;
    }

    if (!targetCompanyId) {
      return res.status(400).json({
        success: false,
        error: "Company ID is required",
        code: "COMPANY_ID_REQUIRED",
      });
    }

    // Preprocess request body: convert empty strings to null
    const processedBody = {
      primaryColor: req.body.primaryColor === "" ? null : req.body.primaryColor,
      secondaryColor: req.body.secondaryColor === "" ? null : req.body.secondaryColor,
    };

    // Validate request body
    const validation = themeColorsSchema.safeParse(processedBody);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid color format",
        details: validation.error.format(),
        code: "VALIDATION_ERROR",
      });
    }

    const { primaryColor, secondaryColor } = validation.data;

    // Check if company exists
    const company = await prisma.company.findUnique({
      where: { id: targetCompanyId },
      select: { id: true, name: true, primaryColor: true, secondaryColor: true },
    });

    if (!company) {
      return res.status(404).json({
        success: false,
        error: "Company not found",
        code: "COMPANY_NOT_FOUND",
      });
    }

    // Update theme colors
    const updateData: { primaryColor?: string | null; secondaryColor?: string | null } = {};
    if (primaryColor !== undefined) {
      updateData.primaryColor = primaryColor || null;
    }
    if (secondaryColor !== undefined) {
      updateData.secondaryColor = secondaryColor || null;
    }

    const updatedCompany = await prisma.company.update({
      where: { id: targetCompanyId },
      data: updateData,
      select: {
        id: true,
        primaryColor: true,
        secondaryColor: true,
      },
    });

    Logger.info(`Theme colors updated for company: ${company.name} by user: ${userId}`);

    return res.status(200).json({
      success: true,
      message: "Theme colors updated successfully",
      data: updatedCompany,
    });
  } catch (error) {
    Logger.error("Failed to update theme colors", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update theme colors. Please try again.",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * Reset theme colors to default (null)
 * Only admins can reset theme colors
 */
export const resetThemeColors = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const userRole = req.user?.role;
    const companyId = req.user?.companyId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    // Check if user is admin
    if (!userRole || !isAdmin(userRole)) {
      return res.status(403).json({
        success: false,
        error: "Only administrators can reset theme colors",
        code: "INSUFFICIENT_PERMISSIONS",
      });
    }

    // Get company ID
    let targetCompanyId = companyId;
    if (userRole === UserRole.GLOBAL_ADMIN && req.body.companyId) {
      targetCompanyId = req.body.companyId;
    }

    if (!targetCompanyId) {
      return res.status(400).json({
        success: false,
        error: "Company ID is required",
        code: "COMPANY_ID_REQUIRED",
      });
    }

    // Check if company exists
    const company = await prisma.company.findUnique({
      where: { id: targetCompanyId },
      select: { id: true, name: true },
    });

    if (!company) {
      return res.status(404).json({
        success: false,
        error: "Company not found",
        code: "COMPANY_NOT_FOUND",
      });
    }

    // Reset theme colors to null
    const updatedCompany = await prisma.company.update({
      where: { id: targetCompanyId },
      data: {
        primaryColor: null,
        secondaryColor: null,
      },
      select: {
        id: true,
        primaryColor: true,
        secondaryColor: true,
      },
    });

    Logger.info(`Theme colors reset for company: ${company.name} by user: ${userId}`);

    return res.status(200).json({
      success: true,
      message: "Theme colors reset to default successfully",
      data: updatedCompany,
    });
  } catch (error) {
    Logger.error("Failed to reset theme colors", error);
    return res.status(500).json({
      success: false,
      error: "Failed to reset theme colors. Please try again.",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * Get company theme colors
 * Returns theme colors for the user's company
 */
export const getThemeColors = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const companyId = req.user?.companyId;
    const userRole = req.user?.role;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    // Get company ID - GLOBAL_ADMIN can specify companyId in query, others use their own company
    let targetCompanyId = companyId;
    if (userRole === UserRole.GLOBAL_ADMIN && req.query.companyId) {
      targetCompanyId = req.query.companyId as string;
    }

    if (!targetCompanyId) {
      return res.status(400).json({
        success: false,
        error: "Company ID is required",
        code: "COMPANY_ID_REQUIRED",
      });
    }

    const company = await prisma.company.findUnique({
      where: { id: targetCompanyId },
      select: {
        id: true,
        primaryColor: true,
        secondaryColor: true,
      },
    });

    if (!company) {
      return res.status(404).json({
        success: false,
        error: "Company not found",
        code: "COMPANY_NOT_FOUND",
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        primaryColor: company.primaryColor,
        secondaryColor: company.secondaryColor,
      },
    });
  } catch (error) {
    Logger.error("Failed to get theme colors", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch theme colors. Please try again.",
      code: "INTERNAL_ERROR",
    });
  }
};
