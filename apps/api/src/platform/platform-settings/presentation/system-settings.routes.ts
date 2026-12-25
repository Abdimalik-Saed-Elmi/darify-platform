/**
 * The paths NestJS serves for the platform's system settings, written ONCE (ADR-060), on the global mount only.
 * src/routes/nest/binders/platform-settings.ts puts the guards in front of exactly these paths.
 */
export const SYSTEM_SETTINGS_ROUTE = "api/v1/global/settings/system";
export const SYSTEM_HEALTH_ROUTE = "api/v1/global/settings/health";
export const SYSTEM_EXPORT_ROUTE = "api/v1/global/settings/export";
