/**
 * The paths NestJS serves for the utility portal's settings, written ONCE (issue #233, P2-19). The controllers register them
 * and the composition root (src/routes/nest/binders/portal-settings.ts) puts the utility mount's legacy guard chain in front
 * of exactly these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * (src/routes/utility/index.ts, mounted at /api/v1/utility.) Their neighbours stay on Express: the dashboard, the buildings
 * and Units, and the bills.
 */
const U = "api/v1/utility";
export const MY_PROVIDERS_ROUTE = `${U}/my-companies`;
export const ACTIVE_PROVIDER_ROUTE = `${U}/active-company`;
export const PORTAL_SETTINGS_ROUTE = `${U}/settings`;
export const PORTAL_EMAIL_ROUTE = `${U}/settings/email`;
export const PORTAL_EMAIL_TEST_ROUTE = `${U}/settings/email/test`;
export const PORTAL_SMS_ROUTE = `${U}/settings/sms`;
export const PORTAL_SMS_TEST_ROUTE = `${U}/settings/sms/test`;
export const PORTAL_SMS_SEND_TEST_ROUTE = `${U}/settings/sms/send-test`;
export const PORTAL_WHATSAPP_ROUTE = `${U}/settings/whatsapp`;
export const PORTAL_WHATSAPP_CONNECT_ROUTE = `${U}/settings/whatsapp/web/connect`;
export const PORTAL_WHATSAPP_DISCONNECT_ROUTE = `${U}/settings/whatsapp/web/disconnect`;
export const PORTAL_WHATSAPP_SEND_TEST_ROUTE = `${U}/settings/whatsapp/send-test`;
export const PORTAL_DOCUMENTS_ROUTE = `${U}/settings/pdf`;
export const PORTAL_DOCUMENT_CONTEXT_ROUTE = `${U}/settings/pdf/context`;
