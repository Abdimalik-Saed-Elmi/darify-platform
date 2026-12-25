/**
 * THE DEALS OF A SALE ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/sales). Each
 * reads the request and writes the response itself, so every check runs in the same order with the same answers. The controller
 * is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/sales.ts).
 */
export const DEALS_HANDLERS = Symbol("DEALS_HANDLERS");

export type DealsHandler = (req: never, res: never) => Promise<unknown>;

export interface DealsHandlers {
  listSalesDeals: DealsHandler;
  createSalesOffer: DealsHandler;
  getSalesDeal: DealsHandler;
  reserveSalesDeal: DealsHandler;
  withdrawSalesDeal: DealsHandler;
  fallThroughSalesDeal: DealsHandler;
  forfeitSalesDeal: DealsHandler;
  startClosingSalesDeal: DealsHandler;
  closeSalesDeal: DealsHandler;
  correctSalesDealDeposit: DealsHandler;
  attachSalesDealPaper: DealsHandler;
}
