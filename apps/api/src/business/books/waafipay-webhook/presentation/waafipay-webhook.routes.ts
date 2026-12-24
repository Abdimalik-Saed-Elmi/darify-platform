/** The path, written ONCE: the controller registers it and src/routes/nest/binders/waafipay-webhooks.ts puts the app's own middleware in front of it. */
export const WAAFIPAY_CALLBACK_ROUTE = "api/v1/webhooks/waafipay/callback";
