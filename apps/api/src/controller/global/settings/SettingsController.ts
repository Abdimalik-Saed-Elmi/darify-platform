import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { PASSWORD_MIN } from "@/lib/password-rules";

// Get system settings
export const getSystemSettings = async (req: Request, res: Response) => {
  try {
    // For now, return default settings
    // In a real app, you'd store these in a database table
    const settings = {
      general: {
        appName: "Sukaan",
        appVersion: "1.0.0",
        timezone: "UTC",
        language: "en",
        maintenanceMode: false,
        debugMode: false,
      },
      commission: {
        defaultRate: 5.0,
        minRate: 1.0,
        maxRate: 15.0,
        autoCalculate: true,
        paymentSchedule: "monthly",
      },
      notifications: {
        emailEnabled: true,
        smsEnabled: false,
        emailProvider: "smtp",
        smsProvider: "twilio",
      },
      security: {
        sessionTimeout: 30,
        maxLoginAttempts: 5,
        twoFactorRequired: false,
        passwordMinLength: PASSWORD_MIN,
        passwordRequireSpecial: true,
      },
    };

    return res.status(200).json({
      success: true,
      data: settings,
    });
  } catch (error) {
    console.error("Error fetching system settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch system settings",
    });
  }
};

// Update system settings
export const updateSystemSettings = async (req: Request, res: Response) => {
  try {
    const { section, settings } = req.body;

    if (!section || !settings) {
      return res.status(400).json({
        success: false,
        error: "Section and settings data required",
      });
    }

    // In a real app, you'd update these in a database
    // For now, just return success
    console.log(`Updating ${section} settings:`, settings);

    return res.status(200).json({
      success: true,
      message: `${section} settings updated successfully`,
      data: settings,
    });
  } catch (error) {
    console.error("Error updating system settings:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update system settings",
    });
  }
};

// Get system health status
export const getSystemHealth = async (req: Request, res: Response) => {
  try {
    // Check database connection by doing a simple count
    await prisma.company.count();

    // Get basic system stats - execute separately to avoid MongoDB issues
    const companyCount = await prisma.company.count();
    const userCount = await prisma.user.count();
    const ownershipCount = await prisma.ownership.count({
      where: { isDeleted: false },
    });

    const health = {
      status: "healthy",
      database: "connected",
      stats: {
        companies: companyCount,
        users: userCount,
        ownerships: ownershipCount,
      },
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      timestamp: new Date().toISOString(),
    };

    return res.status(200).json({
      success: true,
      data: health,
    });
  } catch (error) {
    console.error("Error checking system health:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to check system health",
      data: {
        status: "unhealthy",
        database: "disconnected",
        error: error instanceof Error ? error.message : "Unknown error",
      },
    });
  }
};

// Export system configuration
export const exportSystemConfig = async (req: Request, res: Response) => {
  try {
    const config = {
      general: {
        appName: "Sukaan",
        appVersion: "1.0.0",
        timezone: "UTC",
        language: "en",
      },
      database: {
        provider: "mongodb",
        connection: "connected",
      },
      features: {
        commission: true,
        notifications: true,
        analytics: true,
        reports: true,
      },
      exportDate: new Date().toISOString(),
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename=sukaan-config.json');
    
    return res.status(200).json(config);
  } catch (error) {
    console.error("Error exporting system config:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to export system configuration",
    });
  }
};
