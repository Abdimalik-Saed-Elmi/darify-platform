import { Module, type DynamicModule } from "@nestjs/common";
import { INVENTORY_HANDLERS, type InventoryHandlers } from "./application/inventory";
import {
  createInventoryItem,
  deleteInventoryItem,
  exportInventoryItemsCsv,
  getInventoryItemBatches,
  getInventoryItemById,
  getInventoryItemHistory,
  getInventoryItems,
  getInventoryUsages,
  getLowStockItems,
  previewInventoryUsage,
  recordInventoryAdjustment,
  recordInventoryStockIn,
  recordInventoryUsage,
  setInventoryBatchCost,
  updateInventoryItem,
} from "./infrastructure/inventory-handlers";
import { InventoryController } from "./presentation/inventory.controller";

/** The handlers, bound to the port by token. */
export const inventoryHandlers: InventoryHandlers = {
  getLowStockItems,
  exportInventoryItemsCsv,
  getInventoryItems,
  createInventoryItem,
  getInventoryUsages,
  previewInventoryUsage,
  recordInventoryUsage,
  recordInventoryAdjustment,
  getInventoryItemHistory,
  recordInventoryStockIn,
  getInventoryItemBatches,
  setInventoryBatchCost,
  getInventoryItemById,
  updateInventoryItem,
  deleteInventoryItem,
} as unknown as InventoryHandlers;

/**
 * THE SUPPLIES (INVENTORY ITEMS) MODULE: every route of /inventory/items on both mounts. The module registers the routes
 * and nothing in front of them: the guard chains (each mount's, and checkRole on the adjustments POST) are the
 * composition root's, exactly as the Express router file - not the controller - owned them.
 */
@Module({})
export class InventoryModule {
  static register(): DynamicModule {
    return {
      module: InventoryModule,
      controllers: [InventoryController],
      providers: [{ provide: INVENTORY_HANDLERS, useValue: inventoryHandlers }],
    };
  }
}
