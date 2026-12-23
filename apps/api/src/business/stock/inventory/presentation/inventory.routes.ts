/**
 * The paths NestJS serves for the Supplies of the stock area (inventory items), written ONCE. The controller registers
 * them and the composition root (src/routes/nest/binders/inventory.ts) puts each mount's legacy guard chain in front of
 * exactly these paths.
 *
 * Express mounted one router, Inventory.Routes.ts, on both mounts behind the mount's guards alone:
 *
 *   admin    adminRoutes.use("/inventory", inventoryRoutes)     (src/routes/admin/index.ts)
 *   manager  router.use("/inventory", inventoryRoutes)          (src/routes/manager/Manager.Routes.ts)
 *
 * One route added a guard of its own: POST /items/:itemId/adjustments ran checkRole([ADMIN, MANAGER]) after the mount's
 * guards. The five /inventory/categories routes are src/business/stock/reference-lists (#189).
 */
const on = <P extends string>(rest: P) =>
  ({ admin: `api/v1/admin/inventory${rest}`, manager: `api/v1/manager/inventory${rest}` }) as const;

export const INVENTORY_ITEMS_LOW_STOCK_ROUTES = on("/items/low-stock");
export const INVENTORY_ITEMS_EXPORT_ROUTES = on("/items/export");
export const INVENTORY_ITEMS_ROUTES = on("/items");
export const INVENTORY_ITEM_USAGES_ROUTES = on("/items/:itemId/usages");
export const INVENTORY_ITEM_USAGE_PREVIEW_ROUTES = on("/items/:itemId/usages/preview");
export const INVENTORY_ITEM_ADJUSTMENTS_ROUTES = on("/items/:itemId/adjustments");
export const INVENTORY_ITEM_HISTORY_ROUTES = on("/items/:itemId/history");
export const INVENTORY_ITEM_STOCK_IN_ROUTES = on("/items/:itemId/stock-in");
export const INVENTORY_ITEM_BATCHES_ROUTES = on("/items/:itemId/batches");
export const INVENTORY_ITEM_BATCH_COST_ROUTES = on("/items/:itemId/batches/:batchId/cost");
export const INVENTORY_ITEM_BY_ID_ROUTES = on("/items/:itemId");
