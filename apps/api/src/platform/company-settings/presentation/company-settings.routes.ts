/**
 * The paths NestJS serves for Company settings A, written ONCE (issue #221, P2-18). The controllers register them and the
 * composition root (src/routes/nest/binders/company-settings.ts) puts the admin mount's legacy guard chain in front of
 * exactly these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * (src/routes/admin/setting/index.ts, mounted by src/routes/admin/index.ts as adminRoutes.use("/settings", ...) - admin
 * mount only, no pm write gate.) #233 (P2-19) added Company settings B at the end, and ADR-060 the rest of company-profile and
 * the automation settings (binders/admin-settings.ts), with lease-terms (src/business/pm/lease-terms) and waafipay
 * (src/business/books/waafipay-settings) in modules of their own. No Express settings router is left on the admin mount.
 */
const S = "api/v1/admin/settings";
export const EMAIL_SETTINGS_ROUTE = `${S}/email`;
export const EMAIL_SETTINGS_TEST_ROUTE = `${S}/email/test`;
export const EMAIL_TEMPLATES_ROUTE = `${S}/email-templates`;
export const EMAIL_TEMPLATE_PREVIEW_ROUTE = `${S}/email-templates/preview`;
export const EMAIL_TEMPLATE_BY_ID_ROUTE = `${S}/email-templates/:id`;
export const EMAIL_TEMPLATE_ACTIVATE_ROUTE = `${S}/email-templates/:id/activate`;
export const EMAIL_TEMPLATE_RESTORE_ROUTE = `${S}/email-templates/:id/restore-default`;
export const SMS_SETTINGS_ROUTE = `${S}/sms`;
export const SMS_SETTINGS_TEST_ROUTE = `${S}/sms/test`;
export const SMS_SETTINGS_SEND_TEST_ROUTE = `${S}/sms/send-test`;
export const WHATSAPP_SETTINGS_ROUTE = `${S}/whatsapp`;
export const WHATSAPP_CONNECT_ROUTE = `${S}/whatsapp/web/connect`;
export const WHATSAPP_DISCONNECT_ROUTE = `${S}/whatsapp/web/disconnect`;
export const WHATSAPP_SEND_TEST_ROUTE = `${S}/whatsapp/send-test`;
/** #233 (P2-19): Company settings B. */
export const ALERT_SETTINGS_ROUTE = `${S}/notifications`;
export const DOCUMENT_SETTINGS_ROUTE = `${S}/pdf`;
export const DOCUMENT_CONTEXT_ROUTE = `${S}/pdf/context`;
/** The one settings read of the manager mount (25 December 2026): the documents a manager prints carry the Company's look. */
export const MANAGER_DOCUMENT_CONTEXT_ROUTE = "api/v1/manager/settings/pdf/context";
export const JOB_DEMO_ROUTE = `${S}/job-demo`;
export const COMPANY_LOGO_ROUTE = `${S}/company-profile/logo`;
/** ADR-060: the Company's profile, its time zone list and its automation settings. */
export const COMPANY_PROFILE_ROUTE = `${S}/company-profile`;
export const COMPANY_TIME_ZONES_ROUTE = `${S}/company-profile/timezones`;
export const AUTOMATION_SETTINGS_ROUTE = `${S}/automation`;
