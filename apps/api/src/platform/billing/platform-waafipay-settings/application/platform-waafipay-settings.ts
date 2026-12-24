/**
 * THE PLATFORM'S WAAFIPAY SETTINGS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/global/settings/PlatformWaafiPaySettingsController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same writes
 * and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/platform-integrations.ts).
 */
export const PLATFORM_WAAFIPAY_SETTINGS_HANDLERS = Symbol("PLATFORM_WAAFIPAY_SETTINGS_HANDLERS");

export type PlatformWaafiPaySettingsHandler = (req: never, res: never) => Promise<unknown>;

export interface PlatformWaafiPaySettingsHandlers {
  getPlatformWaafiPaySettings: PlatformWaafiPaySettingsHandler;
  putPlatformWaafiPaySettings: PlatformWaafiPaySettingsHandler;
  postPlatformWaafiPayTest: PlatformWaafiPaySettingsHandler;
}
