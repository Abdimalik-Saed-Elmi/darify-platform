/**
 * The paths NestJS serves for the platform's WaafiPay settings, written ONCE (ADR-060), on the global mount only.
 * src/routes/nest/binders/platform-integrations.ts puts the guards in front of exactly these paths.
 */
export const PLATFORM_WAAFIPAY_ROUTE = "api/v1/global/settings/integrations/waafipay";
export const PLATFORM_WAAFIPAY_TEST_ROUTE = "api/v1/global/settings/integrations/waafipay/test";
