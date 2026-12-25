/**
 * The paths NestJS serves for the platform's e-mail, SMS and WhatsApp settings, written ONCE (ADR-060), on the global mount only.
 * src/routes/nest/binders/platform-integrations.ts puts the guards in front of exactly these paths.
 */
export const PLATFORM_EMAIL_ROUTE = "api/v1/global/settings/integrations/email";
export const PLATFORM_EMAIL_TEST_ROUTE = "api/v1/global/settings/integrations/email/test";
export const PLATFORM_SMS_ROUTE = "api/v1/global/settings/integrations/sms";
export const PLATFORM_SMS_TEST_ROUTE = "api/v1/global/settings/integrations/sms/test";
export const PLATFORM_SMS_SEND_TEST_ROUTE = "api/v1/global/settings/integrations/sms/send-test";
export const PLATFORM_WHATSAPP_ROUTE = "api/v1/global/settings/integrations/whatsapp";
export const PLATFORM_WHATSAPP_CONNECT_ROUTE = "api/v1/global/settings/integrations/whatsapp/web/connect";
export const PLATFORM_WHATSAPP_DISCONNECT_ROUTE = "api/v1/global/settings/integrations/whatsapp/web/disconnect";
export const PLATFORM_WHATSAPP_SEND_TEST_ROUTE = "api/v1/global/settings/integrations/whatsapp/send-test";
