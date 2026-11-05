import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import { z } from "zod";
import { createAuditLog } from "../audit/AuditLogController";

// Define custom interface for authenticated requests
interface User {
  id: string;
  email: string;
  name: string;
  companyId?: string;
  branchId?: string;
  role: string;
}

interface Request extends ExpressRequest {
  user?: User;
}

// Validation schemas
const createSystemFeeSchema = z.object({
  amount: z.number().min(0, "System fee amount must be non-negative"),
  rate: z.number().min(0).max(100).optional(),
  issuedDate: z.string().datetime().optional(),
});

const updateSystemFeeSchema = z.object({
  amount: z.number().min(0, "System fee amount must be non-negative").optional(),
  rate: z.number().min(0).max(100).optional(),
  isActive: z.boolean().optional(),
});

const systemFeeIdSchema = z.object({
  systemFeeId: z.string().min(1, "System fee ID is required"),
});

/**
 * Create a new system fee
 */
export const createSystemFee = async (req: Request, res: Response) => {
  try {  

    const validation = createSystemFeeSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        errors: validation.error.format(),
      });
    }

    const validatedData = validation.data;

    // Deactivate all existing system fees when creating a new one
    await prisma.systemFee.updateMany({
      where: { isActive: true },
      data: { isActive: false },
    });

    // Create new system fee
    const systemFee = await prisma.systemFee.create({
      data: {
        amount: validatedData.amount,
        rate: validatedData.rate || null,
        issuedDate: validatedData.issuedDate ? new Date(validatedData.issuedDate) : new Date(),
        isActive: true,
      },
    });

    // Create audit log
    await createAuditLog({
      action: "CREATE",
      entityType: "SYSTEM_FEE",
      entityId: systemFee.id,
      newData: systemFee,
      description: `Created new system fee with amount: $${systemFee.amount}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
      metadata: {
        systemFeeAmount: systemFee.amount,
        systemFeeRate: systemFee.rate,
        isActive: systemFee.isActive,
      },
    });

    return res.status(201).json({
      success: true,
      data: systemFee,
      message: "System fee created successfully",
    });
  } catch (error) {
    console.error("Error creating system fee:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create system fee",
    });
  }
};

/**
 * Get all system fees with pagination
 */
export const getAllSystemFees = async (req: Request, res: Response) => {
  try {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const [systemFees, totalCount] = await prisma.$transaction([
      prisma.systemFee.findMany({
        where: { isDeleted: false },
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          _count: {
            select: {
              tickets: true,
            },
          },
        },
      }),
      prisma.systemFee.count({
        where: { isDeleted: false },
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: systemFees,
      pagination: {
        page,
        limit,
        totalItems: totalCount,
        totalPages: Math.ceil(totalCount / limit),
      },
    });
  } catch (error) {
    console.error("Error fetching system fees:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch system fees",
    });
  }
};

/**
 * Get active system fee
 */
export const getActiveSystemFee = async (req: Request, res: Response) => {
  try {
    const activeSystemFee = await prisma.systemFee.findFirst({
      where: {
        isActive: true,
        isDeleted: false,
      },
      include: {
        _count: {
          select: {
            tickets: true,
          },
        },
      },
    });

    if (!activeSystemFee) {
      return res.status(404).json({
        success: false,
        error: "No active system fee found",
      });
    }

    return res.status(200).json({
      success: true,
      data: activeSystemFee,
    });
  } catch (error) {
    console.error("Error fetching active system fee:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch active system fee",
    });
  }
};

/**
 * Get system fee by ID
 */
export const getSystemFeeById = async (req: Request, res: Response) => {
  try {
    const { systemFeeId } = req.params;

    const validation = systemFeeIdSchema.safeParse({ systemFeeId });
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        errors: validation.error.format(),
      });
    }

    const systemFee = await prisma.systemFee.findFirst({
      where: {
        id: systemFeeId,
        isDeleted: false,
      },
      include: {
        _count: {
          select: {
            tickets: true,
          },
        },
      },
    });

    if (!systemFee) {
      return res.status(404).json({
        success: false,
        error: "System fee not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: systemFee,
    });
  } catch (error) {
    console.error("Error fetching system fee:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch system fee",
    });
  }
};

/**
 * Update system fee
 */
export const updateSystemFee = async (req: Request, res: Response) => {
  try {
    const { systemFeeId } = req.params;
    

    const validation = updateSystemFeeSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        errors: validation.error.format(),
      });
    }

    const validatedData = validation.data;

    // Check if system fee exists
    const existingSystemFee = await prisma.systemFee.findFirst({
      where: {
        id: systemFeeId,
        isDeleted: false,
      },
    });

    if (!existingSystemFee) {
      return res.status(404).json({
        success: false,
        error: "System fee not found",
      });
    }

    // If activating this system fee, deactivate all others
    if (validatedData.isActive === true) {
      await prisma.systemFee.updateMany({
        where: { 
          isActive: true,
          id: { not: systemFeeId }
        },
        data: { isActive: false },
      });
    }

    // Update system fee
    const updatedSystemFee = await prisma.systemFee.update({
      where: { id: systemFeeId },
      data: validatedData,
      include: {
        _count: {
          select: {
            tickets: true,
          },
        },
      },
    });

    // Create audit log
    await createAuditLog({
      action: "UPDATE",
      entityType: "SYSTEM_FEE",
      entityId: systemFeeId,
      oldData: existingSystemFee,
      newData: updatedSystemFee,
      description: `Updated system fee: $${existingSystemFee.amount} → $${updatedSystemFee.amount}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
      metadata: {
        changes: validatedData,
        previousAmount: existingSystemFee.amount,
        newAmount: updatedSystemFee.amount,
      },
    });

    return res.status(200).json({
      success: true,
      data: updatedSystemFee,
      message: "System fee updated successfully",
    });
  } catch (error) {
    console.error("Error updating system fee:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update system fee",
    });
  }
};

/**
 * Activate system fee (deactivates all others)
 */
export const activateSystemFee = async (req: Request, res: Response) => {
  try {
    const { systemFeeId } = req.params;
    

    const validation = systemFeeIdSchema.safeParse({ systemFeeId });
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        errors: validation.error.format(),
      });
    }

    // Check if system fee exists
    const existingSystemFee = await prisma.systemFee.findFirst({
      where: {
        id: systemFeeId,
        isDeleted: false,
      },
    });

    if (!existingSystemFee) {
      return res.status(404).json({
        success: false,
        error: "System fee not found",
      });
    }

    // Use transaction to ensure only one active system fee
    const result = await prisma.$transaction(async (tx) => {
      // Deactivate all system fees
      await tx.systemFee.updateMany({
        where: { isActive: true },
        data: { isActive: false },
      });

      // Activate the specified system fee
      const activatedSystemFee = await tx.systemFee.update({
        where: { id: systemFeeId },
        data: { isActive: true },
        include: {
          _count: {
            select: {
              tickets: true,
            },
          },
        },
      });

      return activatedSystemFee;
    });

    return res.status(200).json({
      success: true,
      data: result,
      message: "System fee activated successfully",
    });
  } catch (error) {
    console.error("Error activating system fee:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to activate system fee",
    });
  }
};

/**
 * Soft delete system fee
 */
export const deleteSystemFee = async (req: Request, res: Response) => {
  try {
    const { systemFeeId } = req.params;
    

    const validation = systemFeeIdSchema.safeParse({ systemFeeId });
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        errors: validation.error.format(),
      });
    }

    // Check if system fee exists
    const existingSystemFee = await prisma.systemFee.findFirst({
      where: {
        id: systemFeeId,
        isDeleted: false,
      },
    });

    if (!existingSystemFee) {
      return res.status(404).json({
        success: false,
        error: "System fee not found",
      });
    }

    // Don't allow deletion of active system fee
    if (existingSystemFee.isActive) {
      return res.status(400).json({
        success: false,
        error: "Cannot delete active system fee. Please activate another system fee first.",
      });
    }

    // Soft delete system fee
    const deletedSystemFee = await prisma.systemFee.update({
      where: { id: systemFeeId },
      data: { isDeleted: true },
    });

    // Create audit log
    await createAuditLog({
      action: "DELETE",
      entityType: "SYSTEM_FEE",
      entityId: systemFeeId,
      oldData: existingSystemFee,
      newData: deletedSystemFee,
      description: `Deleted system fee with amount: $${existingSystemFee.amount}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
      metadata: {
        deletedAmount: existingSystemFee.amount,
        deletedRate: existingSystemFee.rate,
        wasActive: existingSystemFee.isActive,
      },
    });

    return res.status(200).json({
      success: true,
      message: "System fee deleted successfully",
    });
  } catch (error) {
    console.error("Error deleting system fee:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete system fee",
    });
  }
};

/**
 * Get system fee statistics
 */
export const getSystemFeeStats = async (req: Request, res: Response) => {
  try {
    const [
      totalSystemFees,
      activeSystemFee,
      totalTicketsWithFees,
      totalRevenueFromFees,
    ] = await prisma.$transaction([
      // Total system fees
      prisma.systemFee.count({
        where: { isDeleted: false },
      }),
      // Active system fee
      prisma.systemFee.findFirst({
        where: { isActive: true, isDeleted: false },
      }),
      // Total tickets with system fees
      prisma.ticket.count({
        where: {
          systemFeeId: { not: null },
        },
      }),
      // Total revenue from system fees
      prisma.ticket.aggregate({
        where: {
          systemFeeId: { not: null },
        },
        _sum: {
          systemFeeAmount: true,
        },
      }),
    ]);

    const stats = {
      totalSystemFees,
      activeSystemFee,
      totalTicketsWithFees,
      totalRevenueFromFees: totalRevenueFromFees._sum.systemFeeAmount || 0,
    };

    return res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    console.error("Error fetching system fee statistics:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch system fee statistics",
    });
  }
};

/**
 * Get statistics for a specific system fee
 */
export const getSystemFeeByIdStats = async (req: Request, res: Response) => {
  try {
    const { systemFeeId } = req.params;
    
    // Validate system fee ID
    const idValidation = systemFeeIdSchema.safeParse({ systemFeeId });
    if (!idValidation.success) {
      return res.status(400).json({
        success: false,
        errors: idValidation.error.format(),
      });
    }

    // Check if system fee exists
    const systemFee = await prisma.systemFee.findUnique({
      where: { id: systemFeeId },
    });

    if (!systemFee) {
      return res.status(404).json({
        success: false,
        error: "System fee not found",
      });
    }

    // Get statistics for this specific system fee
    const [
      totalTickets,
      totalRevenue,
      averageTicketValue,
    ] = await prisma.$transaction([
      // Total tickets using this system fee
      prisma.ticket.count({
        where: {
          systemFeeId: systemFeeId,
        },
      }),
      // Total revenue from this system fee
      prisma.ticket.aggregate({
        where: {
          systemFeeId: systemFeeId,
        },
        _sum: {
          systemFeeAmount: true,
        },
      }),
      // Average ticket value
      prisma.ticket.aggregate({
        where: {
          systemFeeId: systemFeeId,
        },
        _avg: {
          systemFeeAmount: true,
        },
      }),
    ]);

    // Mock data for usage by month and agency (in real implementation, this would come from actual data)
    const usageByMonth = [
      { month: "Jan 2024", tickets: 120, revenue: 600.00 },
      { month: "Feb 2024", tickets: 135, revenue: 675.00 },
      { month: "Mar 2024", tickets: 110, revenue: 550.00 },
      { month: "Apr 2024", tickets: 145, revenue: 725.00 },
      { month: "May 2024", tickets: 130, revenue: 650.00 },
      { month: "Jun 2024", tickets: 140, revenue: 700.00 },
      { month: "Jul 2024", tickets: 155, revenue: 775.00 },
      { month: "Aug 2024", tickets: 125, revenue: 625.00 },
      { month: "Sep 2024", tickets: 140, revenue: 700.00 },
      { month: "Oct 2024", tickets: 150, revenue: 750.00 }
    ];

    const usageByAgency = [
      { agencyName: "SkyProperty", tickets: Math.floor(totalTickets * 0.36), revenue: (totalRevenue._sum.systemFeeAmount || 0) * 0.36 },
      { agencyName: "Global Tours", tickets: Math.floor(totalTickets * 0.26), revenue: (totalRevenue._sum.systemFeeAmount || 0) * 0.26 },
      { agencyName: "Elite Travel", tickets: Math.floor(totalTickets * 0.22), revenue: (totalRevenue._sum.systemFeeAmount || 0) * 0.22 },
      { agencyName: "Premium Tours", tickets: Math.floor(totalTickets * 0.16), revenue: (totalRevenue._sum.systemFeeAmount || 0) * 0.16 }
    ];

    const stats = {
      totalTickets,
      totalRevenue: totalRevenue._sum.systemFeeAmount || 0,
      averageTicketValue: averageTicketValue._avg.systemFeeAmount || 0,
      usageByMonth,
      usageByAgency,
    };

    return res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    console.error("Error fetching system fee statistics:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch system fee statistics",
    });
  }
};
