/**
 * THE SHOP PRODUCTS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions Product.Routes.ts called, UNCHANGED and where they were
 * (src/controller/admin/pos/ProductController.ts). Each reads the request and writes the response itself, so every check
 * runs in the same order, with the same transactions, postings and answers. The controller is given them by token and never
 * imports infrastructure (ADR-057's layer rule); the guard chains are the composition root's
 * (src/routes/nest/binders/shop-products.ts), as the router file and its mounts owned them.
 */
export const SHOP_PRODUCT_HANDLERS = Symbol("SHOP_PRODUCT_HANDLERS");

export type ShopProductHandler = (req: never, res: never) => Promise<unknown>;

export interface ShopProductHandlers {
  getSaleProducts: ShopProductHandler;
  createSaleProduct: ShopProductHandler;
  recordSaleProductStockIn: ShopProductHandler;
  getSaleProductBatches: ShopProductHandler;
  setSaleProductBatchCost: ShopProductHandler;
  recordSaleProductAdjustment: ShopProductHandler;
  getSaleProductHistory: ShopProductHandler;
  getSaleProductById: ShopProductHandler;
  updateSaleProduct: ShopProductHandler;
  deleteSaleProduct: ShopProductHandler;
}
