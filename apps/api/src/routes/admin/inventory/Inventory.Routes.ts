import { Router } from "express";
import { UserRole } from "@prisma/client";
import { checkRole } from "@/middlewares/roles";
import {
  getInventoryCategories,
  getInventoryCategoryById,
  createInventoryCategory,
  updateInventoryCategory,
  deleteInventoryCategory,
  getInventoryItems,
  getLowStockItems,
  exportInventoryItemsCsv,
  getInventoryItemById,
  createInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
  getInventoryUsages,
  recordInventoryUsage,
  recordInventoryStockIn,
  getInventoryItemBatches,
  setInventoryBatchCost,
  previewInventoryUsage,
  recordInventoryAdjustment,
  getInventoryItemHistory,
} from "@/controller/admin/inventory/InventoryController";

const InventoryRoute = Router({ mergeParams: true });

// Categories (register before /items/:itemId)
InventoryRoute.get("/categories", getInventoryCategories);
InventoryRoute.post("/categories", createInventoryCategory);
InventoryRoute.get("/categories/:categoryId", getInventoryCategoryById);
InventoryRoute.put("/categories/:categoryId", updateInventoryCategory);
InventoryRoute.delete("/categories/:categoryId", deleteInventoryCategory);

// Items (static paths before /:itemId)
InventoryRoute.get("/items/low-stock", getLowStockItems);
InventoryRoute.get("/items/export", exportInventoryItemsCsv);
InventoryRoute.get("/items", getInventoryItems);
InventoryRoute.post("/items", createInventoryItem);
InventoryRoute.get("/items/:itemId/usages", getInventoryUsages);
InventoryRoute.post("/items/:itemId/usages/preview", previewInventoryUsage);
InventoryRoute.post("/items/:itemId/usages", recordInventoryUsage);
// Stock Adjustments: Building Managers and admins only.
InventoryRoute.post(
  "/items/:itemId/adjustments",
  checkRole([UserRole.ADMIN, UserRole.MANAGER]),
  recordInventoryAdjustment,
);
InventoryRoute.get("/items/:itemId/history", getInventoryItemHistory);
InventoryRoute.post("/items/:itemId/stock-in", recordInventoryStockIn);
InventoryRoute.get("/items/:itemId/batches", getInventoryItemBatches);
InventoryRoute.patch("/items/:itemId/batches/:batchId/cost", setInventoryBatchCost);
InventoryRoute.get("/items/:itemId", getInventoryItemById);
InventoryRoute.put("/items/:itemId", updateInventoryItem);
InventoryRoute.delete("/items/:itemId", deleteInventoryItem);

export default InventoryRoute;
