/**
 * PM'S OWNERS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions Owner.Routes.ts called, UNCHANGED and where they were (src/controller/admin/owner:
 * OwnerController.ts, OwnerFinanceController.ts, OwnerProfileController.ts). Each reads the request and writes the response
 * itself, so every check runs in the same order, with the same transactions, postings, audit rows and answers. The
 * controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chains are the
 * composition root's (src/routes/nest/binders/owners.ts), as the router file's mounts owned them.
 */
export const OWNER_HANDLERS = Symbol("OWNER_HANDLERS");

export type OwnerHandler = (req: never, res: never) => Promise<unknown>;

export interface OwnerHandlers {
  listOwners: OwnerHandler;
  createOwner: OwnerHandler;
  getOwnerLedger: OwnerHandler;
  getOwnerSummary: OwnerHandler;
  listOwnerUnits: OwnerHandler;
  setOwnerUnitServiceCharge: OwnerHandler;
  recordOwnerTopUp: OwnerHandler;
  recordOwnerPayout: OwnerHandler;
  getOwnerById: OwnerHandler;
  updateOwner: OwnerHandler;
  deleteOwner: OwnerHandler;
}
