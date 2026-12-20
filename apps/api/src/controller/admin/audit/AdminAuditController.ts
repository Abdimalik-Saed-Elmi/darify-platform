import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { auditRowForResponse } from "@/lib/audit-redaction";
import { getCompanyIdOrRespond } from "@/utils/company-context";
// ----- brief 9 SW -----
import { hiddenAuditEntityTypes } from "@/areas/platform/access/hidden-traces";
// ----- end brief 9 SW -----

const parseDate = (value: unknown): Date | undefined => {
  if (!value) return undefined;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? undefined : date;
};

export const getCompanyAuditLogs = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const action = req.query.action ? String(req.query.action) : undefined;
    const entityType = req.query.entityType
      ? String(req.query.entityType)
      : undefined;
    const search = req.query.search ? String(req.query.search).trim() : "";
    const startDate = parseDate(req.query.startDate);
    const endDate = parseDate(req.query.endDate);

    const where: any = {
      companyId,
      isDeleted: false,
    };

    if (action) where.action = action;
    if (entityType) where.entityType = entityType;
    // ----- brief 9 SW ----- a Module the Company may not read leaves no trace in its audit list
    const hidden = await hiddenAuditEntityTypes(companyId);
    if (hidden.length) where.NOT = [{ entityType: { in: hidden } }];
    // ----- end brief 9 SW -----

    if (startDate || endDate) {
      where.timestamp = {};
      if (startDate) where.timestamp.gte = startDate;
      if (endDate) where.timestamp.lte = endDate;
    }

    if (search) {
      where.OR = [
        { description: { contains: search, mode: "insensitive" } },
        { userName: { contains: search, mode: "insensitive" } },
        { userEmail: { contains: search, mode: "insensitive" } },
        { entityId: { contains: search, mode: "insensitive" } },
      ];
    }

    const skip = (page - 1) * limit;

    const [data, totalItems] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { timestamp: "desc" },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: data.map(auditRowForResponse),
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
    });
  } catch (error) {
    console.error("Error fetching admin audit logs:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch audit logs",
    });
  }
};

export const getCompanyAuditStats = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    // ----- brief 9 SW ----- a Module the Company may not read leaves no trace in its audit stats
    const hidden = await hiddenAuditEntityTypes(companyId);
    const where = { companyId, isDeleted: false, ...(hidden.length ? { NOT: [{ entityType: { in: hidden } }] } : {}) };
    // ----- end brief 9 SW -----

    const [totalLogs, recentActivity, actionLogs, entityLogs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.count({
        where: {
          ...where,
          timestamp: {
            gte: new Date(Date.now() - 24 * 60 * 60 * 1000),
          },
        },
      }),
      prisma.auditLog.findMany({
        where,
        select: { action: true },
        take: 1000,
      }),
      prisma.auditLog.findMany({
        where,
        select: { entityType: true },
        take: 1000,
      }),
    ]);

    const actionCounts = actionLogs.reduce<Record<string, number>>((acc, row) => {
      acc[row.action] = (acc[row.action] || 0) + 1;
      return acc;
    }, {});

    const entityCounts = entityLogs.reduce<Record<string, number>>((acc, row) => {
      acc[row.entityType] = (acc[row.entityType] || 0) + 1;
      return acc;
    }, {});

    const actionStats = Object.entries(actionCounts)
      .map(([action, count]) => ({ action, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const entityTypeStats = Object.entries(entityCounts)
      .map(([entityType, count]) => ({ entityType, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return res.status(200).json({
      success: true,
      data: {
        totalLogs,
        recentActivity,
        actionStats,
        entityTypeStats,
      },
    });
  } catch (error) {
    console.error("Error fetching admin audit stats:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch audit stats",
    });
  }
};
