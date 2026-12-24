/**
 * A COMPANY'S MODULE SWITCHES, WHICH PLATFORM STAFF HOLD ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/platform/entitlements/entitlement.controller.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/platform-settings.ts).
 */
export const COMPANY_ENTITLEMENTS_HANDLERS = Symbol("COMPANY_ENTITLEMENTS_HANDLERS");

export type CompanyEntitlementsHandler = (req: never, res: never) => Promise<unknown>;

export interface CompanyEntitlementsHandlers {
  getCompanyEntitlements: CompanyEntitlementsHandler;
  putCompanyEntitlement: CompanyEntitlementsHandler;
}
