/**
 * THE DOUBLE-SALE CHECK AND ITS HOLDS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/sales). Each
 * reads the request and writes the response itself, so every check runs in the same order with the same answers. The controller
 * is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/sales.ts).
 */
export const TITLE_HOLDS_HANDLERS = Symbol("TITLE_HOLDS_HANDLERS");

export type TitleHoldsHandler = (req: never, res: never) => Promise<unknown>;

export interface TitleHoldsHandlers {
  previewDoubleSale: TitleHoldsHandler;
  checkDoubleSale: TitleHoldsHandler;
  listHolds: TitleHoldsHandler;
  getHold: TitleHoldsHandler;
  printHold: TitleHoldsHandler;
  resolveHold: TitleHoldsHandler;
}
