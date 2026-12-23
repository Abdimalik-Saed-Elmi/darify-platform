/**
 * CORE'S OWNERSHIP WRITES AND THE UNIT HANDOVER ON NESTJS (issue #207, Phase 3 money slice M05): the port the
 * controller is given.
 *
 * Plan phase-3/02 section 2: WRAP, DO NOT REWRITE. The four handlers below are the functions the Express routers
 * called, UNCHANGED and where they were: createOwnershipForUnit, updateOwnership and deleteOwnership
 * (src/controller/admin/unit/OwnershipController.ts, beside listOwnershipsForUnit), and the
 * handover handler makeUnitHandoverHandler builds over the composition root's ports
 * (src/controller/admin/unit/UnitHandoverController.ts; the ports are src/routes/admin/unit/UnitHandover.Routes.ts's
 * UNIT_HANDOVER_PORTS, wired by src/routes/nest/binders/ownership.ts). Each reads the request and writes the
 * response itself, so every check runs in the same order, with the same bodies, the same transactions (the Ownership
 * write and its Mandate in one; the audit row after it, outside - ruling 3 of batch 1 keeps that), the same log
 * lines and the same 500. No money arithmetic is retyped, and src/architecture/money-writers.ts is unchanged.
 *
 * ADR-060 added the two reads beside them, on the same terms: listOwnershipsForUnit and getUnitHistory.
 *
 * The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chains in
 * front of each route are the composition root's, as the router files owned them. The request and response are the
 * Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no package, so their types are
 * opaque here.
 */
export const OWNERSHIP_WRITE_HANDLERS = Symbol("OWNERSHIP_WRITE_HANDLERS");

export type OwnershipWriteHandler = (req: never, res: never) => Promise<unknown>;

export interface OwnershipWriteHandlers {
  createOwnershipForUnit: OwnershipWriteHandler;
  updateOwnership: OwnershipWriteHandler;
  deleteOwnership: OwnershipWriteHandler;
  unitHandover: OwnershipWriteHandler;
  listOwnershipsForUnit: OwnershipWriteHandler;
  getUnitHistory: OwnershipWriteHandler;
}
