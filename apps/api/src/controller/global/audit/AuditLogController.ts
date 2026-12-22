import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import { auditRowForResponse } from "@/lib/audit-redaction";
import { createAuditLog as writeAuditLog } from "@/lib/audit-log-writer";
import { z } from "zod";

// Define custom interface for authenticated requests
interface User {
  id: string;
  email: string;
  name: string;
  companyId?: string;
  buildingId?: string;
  role: string;
}

interface Request extends ExpressRequest {
  user?: User;
}

// Validation schemas
const auditLogIdSchema = z.object({
  id: z.string().min(1, "Audit log ID is required"),
});

const auditLogSearchSchema = z.object({
  page: z.number().min(1).default(1),
  limit: z.number().min(1).max(100).default(20),
  sortBy: z.enum(["timestamp", "action", "entityType", "userName"]).default("timestamp"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  action: z.string().optional(),
  entityType: z.string().optional(),
  userId: z.string().optional(),
  companyId: z.string().optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  search: z.string().optional(),
  includeDeleted: z.boolean().default(false),
});

/**
 * Get all audit logs with pagination and filtering
 */
export const getAllAuditLogs = async (req: Request, res: Response) => {
  try {
    const validation = auditLogSearchSchema.safeParse({
      ...req.query,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
      includeDeleted: req.query.includeDeleted === "true",
    });

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        errors: validation.error.format(),
      });
    }

    const {
      page,
      limit,
      sortBy,
      sortOrder,
      action,
      entityType,
      userId,
      companyId,
      startDate,
      endDate,
      search,
      includeDeleted,
    } = validation.data;

    const skip = (page - 1) * limit;

    // Build filter conditions
    const where: any = {};

    if (!includeDeleted) {
      where.isDeleted = false;
    }

    if (action) {
      where.action = action;
    }

    if (entityType) {
      where.entityType = entityType;
    }

    if (userId) {
      where.userId = userId;
    }

    if (companyId) {
      where.companyId = companyId;
    }

    if (startDate || endDate) {
      where.timestamp = {};
      if (startDate) {
        where.timestamp.gte = new Date(startDate);
      }
      if (endDate) {
        where.timestamp.lte = new Date(endDate);
      }
    }

    if (search) {
      where.OR = [
        { description: { contains: search, mode: "insensitive" } },
        { userName: { contains: search, mode: "insensitive" } },
        { userEmail: { contains: search, mode: "insensitive" } },
        { entityId: { contains: search, mode: "insensitive" } },
      ];
    }

    const [auditLogs, totalCount] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: auditLogs.map(auditRowForResponse),
      pagination: {
        page,
        limit,
        totalItems: totalCount,
        totalPages: Math.ceil(totalCount / limit),
      },
    });
  } catch (error) {
    console.error("Error fetching audit logs:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch audit logs",
    });
  }
};

/**
 * Get audit log by ID
 */
export const getAuditLogById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const validation = auditLogIdSchema.safeParse({ id });
    
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        errors: validation.error.format(),
      });
    }

    const auditLog = await prisma.auditLog.findUnique({
      where: { id: validation.data.id },
    });

    if (!auditLog) {
      return res.status(404).json({
        success: false,
        error: "Audit log not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: auditRowForResponse(auditLog),
    });
  } catch (error) {
    console.error("Error fetching audit log by ID:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch audit log",
    });
  }
};

/**
 * Get audit logs for a specific entity
 */
export const getAuditLogsByEntity = async (req: Request, res: Response) => {
  try {
    const { entityType, entityId } = req.params;
    const { page = 1, limit = 20 } = req.query;

    const skip = (Number(page) - 1) * Number(limit);

    const where = {
      entityType,
      entityId,
      isDeleted: false,
    };

    const [auditLogs, totalCount] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        skip,
        take: Number(limit),
        orderBy: { timestamp: "desc" },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: auditLogs.map(auditRowForResponse),
      pagination: {
        page: Number(page),
        limit: Number(limit),
        totalItems: totalCount,
        totalPages: Math.ceil(totalCount / Number(limit)),
      },
    });
  } catch (error) {
    console.error("Error fetching audit logs by entity:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch audit logs",
    });
  }
};

/**
 * Get audit logs for a specific user
 */
export const getAuditLogsByUser = async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { page = 1, limit = 20 } = req.query;

    const skip = (Number(page) - 1) * Number(limit);

    const where = {
      userId,
      isDeleted: false,
    };

    const [auditLogs, totalCount] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        skip,
        take: Number(limit),
        orderBy: { timestamp: "desc" },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: auditLogs.map(auditRowForResponse),
      pagination: {
        page: Number(page),
        limit: Number(limit),
        totalItems: totalCount,
        totalPages: Math.ceil(totalCount / Number(limit)),
      },
    });
  } catch (error) {
    console.error("Error fetching audit logs by user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch audit logs",
    });
  }
};

/**
 * Get audit log statistics
 */
export const getAuditLogStats = async (req: Request, res: Response) => {
  try {
    const { startDate, endDate } = req.query;

    const where: any = { isDeleted: false };

    if (startDate || endDate) {
      where.timestamp = {};
      if (startDate) {
        where.timestamp.gte = new Date(startDate as string);
      }
      if (endDate) {
        where.timestamp.lte = new Date(endDate as string);
      }
    }

    // Execute queries separately to avoid transaction issues with MongoDB
    const totalLogs = await prisma.auditLog.count({ where });
    
    // Use findMany instead of groupBy to avoid MongoDB issues
    const actionLogs = await prisma.auditLog.findMany({
      where,
      select: { action: true },
      take: 1000,
    });
    
    const actionStatsMap = new Map();
    actionLogs.forEach(log => {
      const key = log.action;
      actionStatsMap.set(key, (actionStatsMap.get(key) || 0) + 1);
    });
    
    const actionStats = Array.from(actionStatsMap.entries())
      .map(([action, count]) => ({
        action,
        _count: { action: count }
      }))
      .sort((a, b) => b._count.action - a._count.action);
    
    const entityTypeLogs = await prisma.auditLog.findMany({
      where,
      select: { entityType: true },
      take: 1000,
    });
    
    const entityTypeStatsMap = new Map();
    entityTypeLogs.forEach(log => {
      const key = log.entityType;
      entityTypeStatsMap.set(key, (entityTypeStatsMap.get(key) || 0) + 1);
    });
    
    const entityTypeStats = Array.from(entityTypeStatsMap.entries())
      .map(([entityType, count]) => ({
        entityType,
        _count: { entityType: count }
      }))
      .sort((a, b) => b._count.entityType - a._count.entityType);
    
    // Use findMany instead of groupBy to avoid MongoDB issues
    const userLogs = await prisma.auditLog.findMany({
      where: { ...where, userId: { not: null } },
      select: {
        userId: true,
        userName: true,
        userEmail: true,
        userRole: true,
        companyId: true,
        companyName: true,
        metadata: true,
        timestamp: true,
      },
      take: 1000, // Get more records to group manually
    });
    
    // Group manually
    const userStatsMap = new Map();
    userLogs.forEach(log => {
      const key = log.userId;
      if (userStatsMap.has(key)) {
        const existing = userStatsMap.get(key);
        userStatsMap.set(key, { ...existing, count: existing.count + 1 });
      } else {
        userStatsMap.set(key, { 
          userId: log.userId,
          userName: log.userName,
          count: 1 
        });
      }
    });
    
    const userStats = Array.from(userStatsMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
    
    const recentActivity = await prisma.auditLog.count({
      where: {
        ...where,
        timestamp: {
          gte: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      },
    });

    const stats = {
      totalLogs,
      recentActivity,
      actionStats: actionStats.map(stat => ({
        action: stat.action,
        count: (stat._count as any)?.action || 0,
      })),
      entityTypeStats: entityTypeStats.map(stat => ({
        entityType: stat.entityType,
        count: (stat._count as any)?.entityType || 0,
      })),
      topUsers: userStats.map(stat => ({
        userId: stat.userId,
        userName: stat.userName,
        count: stat.count,
      })),
    };

    return res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    console.error("Error fetching audit log statistics:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch audit log statistics",
    });
  }
};

/**
 * Create audit log entry (for internal use). The writer is kernel machinery
 * (KERNEL-SPLIT-design.md §2): it moved, unchanged, to src/lib/audit-log-writer.ts,
 * and is re-exported here so every existing caller keeps its import.
 */
export { createAuditLog } from "@/lib/audit-log-writer";

/**
 * Soft delete audit log
 */
export const deleteAuditLog = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const validation = auditLogIdSchema.safeParse({ id });
    
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        errors: validation.error.format(),
      });
    }

    // A row is hidden once: an id nobody has, or a row already hidden, is answered 404. The conditional write makes
    // the second of two hides at once the same answer. Hiding a row is itself recorded, in a row of its own written in
    // the same transaction: who hid which row, and when (that row's own time).
    const user = req.user;
    const auditLog = await prisma.$transaction(async (tx) => {
      const hidden = await tx.auditLog.updateMany({
        where: { id: validation.data.id, isDeleted: false },
        data: { isDeleted: true },
      });
      if (hidden.count === 0) return null;
      const row = await tx.auditLog.findFirstOrThrow({ where: { id: validation.data.id } });
      await writeAuditLog({
        action: "HIDE",
        entityType: "AUDIT_LOG",
        entityId: row.id,
        oldData: { isDeleted: false },
        newData: { isDeleted: true },
        description: `Hid the audit row ${row.id} (${row.action} ${row.entityType})`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: user?.id,
        userName: user?.name,
        userEmail: user?.email,
        userRole: user?.role,
        companyId: user?.companyId,
        metadata: { hiddenAction: row.action, hiddenEntityType: row.entityType, hiddenEntityId: row.entityId, hiddenCompanyId: row.companyId },
      }, tx);
      return row;
    });
    if (!auditLog) {
      return res.status(404).json({ success: false, error: "Audit log not found" });
    }

    return res.status(200).json({
      success: true,
      data: auditRowForResponse(auditLog),
      message: "Audit log deleted successfully",
    });
  } catch (error) {
    console.error("Error deleting audit log:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete audit log",
    });
  }
};
