/**
 * The paths NestJS serves for the Shop Products, written ONCE (ADR-060). The controller registers them and
 * src/routes/nest/binders/shop-products.ts puts each mount's guards in front of exactly these paths. The categories
 * (/pos/products/categories) are src/business/shop/product-category's (#189).
 */
const on = <P extends string>(rest: P) =>
  ({ admin: `api/v1/admin/pos/products${rest}`, manager: `api/v1/manager/pos/products${rest}` }) as const;

export const PRODUCTS_ROUTES = on("");
export const PRODUCT_STOCK_IN_ROUTES = on("/:productId/stock-in");
export const PRODUCT_BATCHES_ROUTES = on("/:productId/batches");
export const PRODUCT_BATCH_COST_ROUTES = on("/:productId/batches/:batchId/cost");
export const PRODUCT_ADJUSTMENTS_ROUTES = on("/:productId/adjustments");
export const PRODUCT_HISTORY_ROUTES = on("/:productId/history");
export const PRODUCT_BY_ID_ROUTES = on("/:productId");
