/**
 * THE SUPPLIES (INVENTORY ITEMS) ON NESTJS: the port the controller is given.
 *
 * The fifteen handlers are InventoryController.ts's, MOVED UNCHANGED to ../infrastructure/inventory-handlers.ts: each
 * reads the request and writes the response itself, exactly as it did behind the Express router, so every check runs in
 * the same order with the same answers. The controller is given them by token and never imports infrastructure
 * (ADR-057's layer rule); the guard chains in front of each route are the composition root's
 * (src/routes/nest/binders/inventory.ts), as the router file owned them.
 *
 * The request and response are the Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no
 * package, so their types are opaque here.
 */
export const INVENTORY_HANDLERS = Symbol("INVENTORY_HANDLERS");

export type InventoryHandler = (req: never, res: never) => Promise<unknown>;

export interface InventoryHandlers {
  getLowStockItems: InventoryHandler;
  exportInventoryItemsCsv: InventoryHandler;
  getInventoryItems: InventoryHandler;
  createInventoryItem: InventoryHandler;
  getInventoryUsages: InventoryHandler;
  previewInventoryUsage: InventoryHandler;
  recordInventoryUsage: InventoryHandler;
  recordInventoryAdjustment: InventoryHandler;
  getInventoryItemHistory: InventoryHandler;
  recordInventoryStockIn: InventoryHandler;
  getInventoryItemBatches: InventoryHandler;
  setInventoryBatchCost: InventoryHandler;
  getInventoryItemById: InventoryHandler;
  updateInventoryItem: InventoryHandler;
  deleteInventoryItem: InventoryHandler;
}
