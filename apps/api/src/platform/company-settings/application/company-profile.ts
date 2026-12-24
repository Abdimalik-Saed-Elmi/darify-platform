/**
 * A COMPANY'S PROFILE AND ITS AUTOMATION SETTINGS ON NESTJS (ADR-060): the port their controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/setting/CompanyProfileController.ts and AutomationSettingsController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/admin-settings.ts).
 */
export const COMPANY_PROFILE_HANDLERS = Symbol("COMPANY_PROFILE_HANDLERS");

export type CompanyProfileHandler = (req: never, res: never) => Promise<unknown>;

export interface CompanyProfileHandlers {
  getCompanyProfile: CompanyProfileHandler;
  getCompanyTimeZoneOptions: CompanyProfileHandler;
  updateCompanyProfile: CompanyProfileHandler;
  getAutomationSettings: CompanyProfileHandler;
  updateAutomationSettings: CompanyProfileHandler;
}
