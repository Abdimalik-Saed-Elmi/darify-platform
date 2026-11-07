/**
 * The audit writer (kernel machinery, KERNEL-SPLIT-design.md §2). Moved unchanged
 * from src/controller/global/audit/AuditLogController.ts, which re-exports it.
 * It writes the AuditLog, whose record references are opaque (ADR-019), so it
 * depends on nothing but the Prisma client.
 */
import prisma from "@/lib/prisma";

/**
 * Create audit log entry (for internal use)
 */
export const createAuditLog = async (data: {
  action: string;
  entityType: string;
  entityId?: string;
  oldData?: any;
  newData?: any;
  description?: string;
  ipAddress?: string;
  userAgent?: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  userRole?: string;
  companyId?: string;
  companyName?: string;
  metadata?: any;
}) => {
  try {
    const auditLog = await prisma.auditLog.create({
      data: {
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId,
        oldData: data.oldData,
        newData: data.newData,
        description: data.description,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
        userId: data.userId,
        userName: data.userName,
        userEmail: data.userEmail,
        userRole: data.userRole,
        companyId: data.companyId,
        companyName: data.companyName,
        metadata: data.metadata,
      },
    });

    return auditLog;
  } catch (error) {
    console.error("Error creating audit log:", error);
    throw error;
  }
};
