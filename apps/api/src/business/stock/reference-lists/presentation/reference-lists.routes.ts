/**
 * The paths NestJS serves for the stock area's reference lists, written ONCE (issue #189, P2-14). The controller
 * registers them and the composition root (src/routes/nest/ported-routes.ts) puts each mount's legacy guard chain in
 * front of exactly these paths, so a path cannot be served without its guards by being spelt twice:
 *
 *   /admin/units-of-measure, /admin/suppliers, /admin/inventory/categories        the admin mount's guards
 *   /manager/units-of-measure, /manager/suppliers, /manager/inventory/categories  the manager mount's guards
 *
 * and, on the two Units of Measure writes only, the route's own authorize(UserRole.ADMIN) after them
 * (src/routes/admin/inventory/UnitsOfMeasure.Routes.ts, src/routes/admin/index.ts and Manager.Routes.ts before #189).
 * None of these mounts had the pm write gate. Their neighbours stay on Express: every /inventory/items route
 * (Inventory.Routes.ts) and /supplier-accounts.
 */
export const UNITS_OF_MEASURE_ROUTES = {
  admin: "api/v1/admin/units-of-measure",
  manager: "api/v1/manager/units-of-measure",
} as const;

export const UNIT_OF_MEASURE_BY_ID_ROUTES = {
  admin: "api/v1/admin/units-of-measure/:unitId",
  manager: "api/v1/manager/units-of-measure/:unitId",
} as const;

export const SUPPLIERS_ROUTES = {
  admin: "api/v1/admin/suppliers",
  manager: "api/v1/manager/suppliers",
} as const;

export const SUPPLIER_BY_ID_ROUTES = {
  admin: "api/v1/admin/suppliers/:supplierId",
  manager: "api/v1/manager/suppliers/:supplierId",
} as const;

export const INVENTORY_CATEGORIES_ROUTES = {
  admin: "api/v1/admin/inventory/categories",
  manager: "api/v1/manager/inventory/categories",
} as const;

export const INVENTORY_CATEGORY_BY_ID_ROUTES = {
  admin: "api/v1/admin/inventory/categories/:categoryId",
  manager: "api/v1/manager/inventory/categories/:categoryId",
} as const;
