/**
 * THE TILL AND THE SHOP ACCOUNTS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions Pos.Routes.ts called, UNCHANGED and where they were (src/controller/admin/pos/PosController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * postings and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chains are the composition root's (src/routes/nest/binders/till.ts), as the router file and its mounts owned them.
 */
export const TILL_HANDLERS = Symbol("TILL_HANDLERS");

export type TillHandler = (req: never, res: never) => Promise<unknown>;

export interface TillHandlers {
  getPosCatalog: TillHandler;
  getTenantUnitsForPos: TillHandler;
  listPosSales: TillHandler;
  createPosSale: TillHandler;
  getPosSaleById: TillHandler;
  voidPosSale: TillHandler;
  removePosSale: TillHandler;
  listPosLedgers: TillHandler;
  getPosTenantLedger: TillHandler;
  recordPosTenantPayment: TillHandler;
}
