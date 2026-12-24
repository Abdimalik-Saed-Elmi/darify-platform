/** Lane 4 (ADR-060): every route this lane has moved to NestJS, written by hand as "METHOD /api/v1/<mount>/<path>". ./index.ts says who reads it. */
export const LANE_4_MOVED: readonly string[] = [
  // The audit log, every route of Audit.Routes.ts (admin) and auditRoutes.ts (global).
  "GET /api/v1/admin/audit-logs",
  "GET /api/v1/admin/audit-logs/stats",
  "GET /api/v1/global/audit-logs",
  "GET /api/v1/global/audit-logs/stats",
  "GET /api/v1/global/audit-logs/entity/:entityType/:entityId",
  "GET /api/v1/global/audit-logs/user/:userId",
  "GET /api/v1/global/audit-logs/:id",
  "DELETE /api/v1/global/audit-logs/:id",
  // The alarms, every route of Alarm.Routes.ts (admin) and alarmRoutes.ts (global).
  "GET /api/v1/admin/alarms",
  "POST /api/v1/admin/alarms/:id/seen",
  "GET /api/v1/global/alarms",
  "POST /api/v1/global/alarms/:id/seen",
  // The automation jobs, every route of Automation.Routes.ts.
  "GET /api/v1/admin/automation/jobs",
  "POST /api/v1/admin/automation/run/:jobName",
  // Module access, every route of ModuleAccess.Routes.ts.
  "GET /api/v1/admin/module-access",
  "PUT /api/v1/admin/module-access/users/:userId/:capability",
  // The last of /admin/settings: company-profile, automation, lease-terms and waafipay.Routes.ts.
  "GET /api/v1/admin/settings/company-profile",
  "GET /api/v1/admin/settings/company-profile/timezones",
  "PUT /api/v1/admin/settings/company-profile",
  "GET /api/v1/admin/settings/automation",
  "PUT /api/v1/admin/settings/automation",
  "GET /api/v1/admin/settings/lease-terms",
  "PUT /api/v1/admin/settings/lease-terms",
  "GET /api/v1/admin/settings/waafipay",
  "PUT /api/v1/admin/settings/waafipay",
  "POST /api/v1/admin/settings/waafipay/test",
];
