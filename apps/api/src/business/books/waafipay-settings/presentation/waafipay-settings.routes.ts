/**
 * The paths NestJS serves for a Company's WaafiPay settings, written ONCE (ADR-060), admin mount only.
 * src/routes/nest/binders/admin-settings.ts puts the admin mount's guards in front of exactly these paths.
 */
export const WAAFIPAY_SETTINGS_ROUTE = "api/v1/admin/settings/waafipay";
export const WAAFIPAY_SETTINGS_TEST_ROUTE = "api/v1/admin/settings/waafipay/test";
