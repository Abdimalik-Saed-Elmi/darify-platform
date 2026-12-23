/**
 * The paths NestJS serves for the shop's product categories, written ONCE (issue #189, P2-14). The controller registers
 * them and the composition root (src/routes/nest/ported-routes.ts) puts each mount's legacy guard chain in front of
 * exactly these paths:
 *
 *   /admin/pos/products/categories     the admin mount's guards
 *   /manager/pos/products/categories   the manager mount's guards
 *
 * (src/routes/admin/pos/Product.Routes.ts, mounted by Pos.Routes.ts at /products, before #189.) There is no
 * GET of one category: /pos/products/categories/:categoryId answered only PUT and DELETE. Every other /pos/products
 * route - the products themselves, their stock, batches and adjustments - is money and stays on Express.
 */
export const PRODUCT_CATEGORIES_ROUTES = {
  admin: "api/v1/admin/pos/products/categories",
  manager: "api/v1/manager/pos/products/categories",
} as const;

export const PRODUCT_CATEGORY_BY_ID_ROUTES = {
  admin: "api/v1/admin/pos/products/categories/:categoryId",
  manager: "api/v1/manager/pos/products/categories/:categoryId",
} as const;
