import { Module, type DynamicModule } from "@nestjs/common";
import { getCompanyAuditLogs, getCompanyAuditStats } from "@/controller/admin/audit/AdminAuditController";
import { deleteAuditLog, getAllAuditLogs, getAuditLogById, getAuditLogsByEntity, getAuditLogsByUser, getAuditLogStats } from "@/controller/global/audit/AuditLogController";
import { AUDIT_LOG_HANDLERS, type AuditLogHandlers } from "./application/audit-log";
import { AuditLogController } from "./presentation/audit-log.controller";

/** The handlers, bound to the port by token. */
export const auditLogHandlers: AuditLogHandlers = {
  getCompanyAuditLogs,
  getCompanyAuditStats,
  getAllAuditLogs,
  getAuditLogStats,
  getAuditLogsByEntity,
  getAuditLogsByUser,
  getAuditLogById,
  deleteAuditLog,
} as unknown as AuditLogHandlers;

/** PLATFORM'S AUDIT LOG MODULE. It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class AuditLogModule {
  static register(): DynamicModule {
    return {
      module: AuditLogModule,
      controllers: [AuditLogController],
      providers: [{ provide: AUDIT_LOG_HANDLERS, useValue: auditLogHandlers }],
    };
  }
}
