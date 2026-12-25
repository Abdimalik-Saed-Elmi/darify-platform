/**
 * THE PLATFORM'S E-MAIL TEMPLATES ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/global/settings/PlatformEmailTemplateController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/platform-settings.ts).
 */
export const PLATFORM_EMAIL_TEMPLATES_HANDLERS = Symbol("PLATFORM_EMAIL_TEMPLATES_HANDLERS");

export type PlatformEmailTemplatesHandler = (req: never, res: never) => Promise<unknown>;

export interface PlatformEmailTemplatesHandlers {
  listTemplates: PlatformEmailTemplatesHandler;
  previewTemplate: PlatformEmailTemplatesHandler;
  testTemplate: PlatformEmailTemplatesHandler;
  createTemplate: PlatformEmailTemplatesHandler;
  getTemplate: PlatformEmailTemplatesHandler;
  updateTemplate: PlatformEmailTemplatesHandler;
  activateTemplate: PlatformEmailTemplatesHandler;
  restoreTemplate: PlatformEmailTemplatesHandler;
  removeTemplate: PlatformEmailTemplatesHandler;
}
