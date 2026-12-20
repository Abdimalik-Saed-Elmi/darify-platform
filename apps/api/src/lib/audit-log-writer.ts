/**
 * The audit writer (kernel machinery, KERNEL-SPLIT-design.md §2). Moved unchanged
 * from src/controller/global/audit/AuditLogController.ts, which re-exports it.
 * It writes the AuditLog, whose record references are opaque (ADR-019), so it
 * depends on nothing but the Prisma client.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { redactSecrets } from "@/lib/audit-redaction";

/**
 * The client the row is written through: the process's client by default, or a transaction's, so a caller can put
 * the audit row in the SAME transaction as the write it records (#146 items 4 and 5: no rate changes without its
 * audit row). Either way it is this one writer, with these fields.
 */
export type AuditLogClient = Pick<Prisma.TransactionClient, "auditLog">;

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
}, client: AuditLogClient = prisma) => {
  try {
    const auditLog = await client.auditLog.create({
      data: {
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId,
        oldData: redactSecrets(data.oldData),
        newData: redactSecrets(data.newData),
        description: data.description,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
        userId: data.userId,
        userName: data.userName,
        userEmail: data.userEmail,
        userRole: data.userRole,
        companyId: data.companyId,
        companyName: data.companyName,
        metadata: redactSecrets(data.metadata),
      },
    });

    return auditLog;
  } catch (error) {
    console.error("Error creating audit log:", error);
    throw error;
  }
};
