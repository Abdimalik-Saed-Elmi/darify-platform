/**
 * THE AUDIT LOG ON NESTJS (ADR-060): the port the controllers are given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/audit/AdminAuditController.ts and src/controller/global/audit/AuditLogController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/audit-log.ts).
 * Each row is answered through auditRowForResponse, which hides the secret values of its images and metadata.
 */
export const AUDIT_LOG_HANDLERS = Symbol("AUDIT_LOG_HANDLERS");

export type AuditLogHandler = (req: never, res: never) => Promise<unknown>;

export interface AuditLogHandlers {
  getCompanyAuditLogs: AuditLogHandler;
  getCompanyAuditStats: AuditLogHandler;
  getAllAuditLogs: AuditLogHandler;
  getAuditLogStats: AuditLogHandler;
  getAuditLogsByEntity: AuditLogHandler;
  getAuditLogsByUser: AuditLogHandler;
  getAuditLogById: AuditLogHandler;
  deleteAuditLog: AuditLogHandler;
}
