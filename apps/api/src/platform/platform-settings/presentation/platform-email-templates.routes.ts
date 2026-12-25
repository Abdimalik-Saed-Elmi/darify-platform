/**
 * The paths NestJS serves for the platform's e-mail templates, written ONCE (ADR-060), on the global mount only.
 * src/routes/nest/binders/platform-settings.ts puts the guards in front of exactly these paths.
 */
export const EMAIL_TEMPLATES_ROUTE = "api/v1/global/settings/email-templates";
export const EMAIL_TEMPLATE_PREVIEW_ROUTE = "api/v1/global/settings/email-templates/preview";
export const EMAIL_TEMPLATE_TEST_ROUTE = "api/v1/global/settings/email-templates/test";
export const EMAIL_TEMPLATE_ROUTE = "api/v1/global/settings/email-templates/:id";
export const EMAIL_TEMPLATE_ACTIVATE_ROUTE = "api/v1/global/settings/email-templates/:id/activate";
export const EMAIL_TEMPLATE_RESTORE_ROUTE = "api/v1/global/settings/email-templates/:id/restore-default";
