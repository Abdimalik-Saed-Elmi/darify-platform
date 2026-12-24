/**
 * A COMPANY'S LEASE TERMS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/lease/LeaseTermsSettingsController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/admin-settings.ts).
 */
export const LEASE_TERMS_HANDLERS = Symbol("LEASE_TERMS_HANDLERS");

export type LeaseTermsHandler = (req: never, res: never) => Promise<unknown>;

export interface LeaseTermsHandlers {
  getLeaseTermsSettings: LeaseTermsHandler;
  updateLeaseTermsSettings: LeaseTermsHandler;
}
