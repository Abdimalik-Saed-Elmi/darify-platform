/**
 * A COMPANY'S WAAFIPAY SETTINGS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/setting/WaafiIntegrarion.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/admin-settings.ts).
 * No answer carries the API key or the signing secret: each says only that it is set.
 */
export const WAAFIPAY_SETTINGS_HANDLERS = Symbol("WAAFIPAY_SETTINGS_HANDLERS");

export type WaafiPaySettingsHandler = (req: never, res: never) => Promise<unknown>;

export interface WaafiPaySettingsHandlers {
  getWaafiPaySettings: WaafiPaySettingsHandler;
  putWaafiPaySettings: WaafiPaySettingsHandler;
  postWaafiPaySettingsTest: WaafiPaySettingsHandler;
}
