/**
 * The paths NestJS serves for the alarm lists, written ONCE (ADR-060): a Company's on the admin mount, the platform's on the global
 * mount. src/routes/nest/binders/alarms.ts puts each mount's guards in front of exactly these paths.
 */
export const COMPANY_ALARMS_ROUTE = "api/v1/admin/alarms";
export const COMPANY_ALARM_SEEN_ROUTE = "api/v1/admin/alarms/:id/seen";
export const PLATFORM_ALARMS_ROUTE = "api/v1/global/alarms";
export const PLATFORM_ALARM_SEEN_ROUTE = "api/v1/global/alarms/:id/seen";
