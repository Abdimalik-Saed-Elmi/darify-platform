/**
 * LISTINGS, AND A BUILDING PUT INTO SALES, ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the ones the Express router called, UNCHANGED (../../sales.controller.ts). Each reads the request and writes
 * the response itself, so every check runs in the same order with the same answers. The controller is given them by token and
 * never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's (src/routes/nest/binders/sales.ts).
 */
export const LISTINGS_HANDLERS = Symbol("LISTINGS_HANDLERS");

export type ListingsHandler = (req: never, res: never) => Promise<unknown>;

export interface ListingsHandlers {
  attachBuilding: ListingsHandler;
  updateBuildingAttachment: ListingsHandler;
  list: ListingsHandler;
  create: ListingsHandler;
  getOne: ListingsHandler;
  update: ListingsHandler;
  changeState: ListingsHandler;
}
