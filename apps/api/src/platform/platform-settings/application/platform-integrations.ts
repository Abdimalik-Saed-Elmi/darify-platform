/**
 * THE PLATFORM'S E-MAIL, SMS AND WHATSAPP SETTINGS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/global/settings/IntegrationSettingsController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same writes
 * and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/platform-integrations.ts).
 */
export const PLATFORM_INTEGRATIONS_HANDLERS = Symbol("PLATFORM_INTEGRATIONS_HANDLERS");

export type PlatformIntegrationsHandler = (req: never, res: never) => Promise<unknown>;

export interface PlatformIntegrationsHandlers {
  getPlatformEmailSettings: PlatformIntegrationsHandler;
  putPlatformEmailSettings: PlatformIntegrationsHandler;
  postPlatformEmailTest: PlatformIntegrationsHandler;
  getPlatformSmsSettings: PlatformIntegrationsHandler;
  putPlatformSmsSettings: PlatformIntegrationsHandler;
  postPlatformSmsTest: PlatformIntegrationsHandler;
  postPlatformSmsSendTest: PlatformIntegrationsHandler;
  getPlatformWhatsAppSettings: PlatformIntegrationsHandler;
  putPlatformWhatsAppSettings: PlatformIntegrationsHandler;
  postPlatformWhatsAppWebConnect: PlatformIntegrationsHandler;
  postPlatformWhatsAppWebDisconnect: PlatformIntegrationsHandler;
  postPlatformWhatsAppSendTest: PlatformIntegrationsHandler;
}
