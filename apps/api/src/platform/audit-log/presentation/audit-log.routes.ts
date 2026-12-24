/**
 * The paths NestJS serves for the audit log, written ONCE (ADR-060): a Company's own on the admin mount, everything on the global mount.
 * src/routes/nest/binders/audit-log.ts puts each mount's guards in front of exactly these paths.
 */
export const COMPANY_AUDIT_LOGS_ROUTE = "api/v1/admin/audit-logs";
export const COMPANY_AUDIT_STATS_ROUTE = "api/v1/admin/audit-logs/stats";
export const AUDIT_LOGS_ROUTE = "api/v1/global/audit-logs";
export const AUDIT_STATS_ROUTE = "api/v1/global/audit-logs/stats";
export const AUDIT_LOGS_BY_ENTITY_ROUTE = "api/v1/global/audit-logs/entity/:entityType/:entityId";
export const AUDIT_LOGS_BY_USER_ROUTE = "api/v1/global/audit-logs/user/:userId";
export const AUDIT_LOG_BY_ID_ROUTE = "api/v1/global/audit-logs/:id";
