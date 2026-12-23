import { Controller, Delete, Get, Inject, Patch, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { INVENTORY_HANDLERS, type InventoryHandlers } from "../application/inventory";
import {
  INVENTORY_ITEMS_LOW_STOCK_ROUTES,
  INVENTORY_ITEMS_EXPORT_ROUTES,
  INVENTORY_ITEMS_ROUTES,
  INVENTORY_ITEM_USAGES_ROUTES,
  INVENTORY_ITEM_USAGE_PREVIEW_ROUTES,
  INVENTORY_ITEM_ADJUSTMENTS_ROUTES,
  INVENTORY_ITEM_HISTORY_ROUTES,
  INVENTORY_ITEM_STOCK_IN_ROUTES,
  INVENTORY_ITEM_BATCHES_ROUTES,
  INVENTORY_ITEM_BATCH_COST_ROUTES,
  INVENTORY_ITEM_BY_ID_ROUTES,
} from "./inventory.routes";

/**
 * THE SUPPLIES (INVENTORY ITEMS) ON NESTJS: every route of Inventory.Routes.ts on both mounts - that file is deleted.
 * Each route answers through the handler its Express router called (../application/inventory.ts says why they are the
 * same functions). The order of the routes below is the router's own: the static paths come before /items/:itemId.
 */
@Controller()
export class InventoryController {
  constructor(@Inject(INVENTORY_HANDLERS) private readonly handlers: InventoryHandlers) {}

  /** GET /inventory/items/low-stock (getLowStockItems). */
  @Get([INVENTORY_ITEMS_LOW_STOCK_ROUTES.admin, INVENTORY_ITEMS_LOW_STOCK_ROUTES.manager])
  lowStock(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getLowStockItems(req as never, res as never);
  }

  /** GET /inventory/items/export (exportInventoryItemsCsv). */
  @Get([INVENTORY_ITEMS_EXPORT_ROUTES.admin, INVENTORY_ITEMS_EXPORT_ROUTES.manager])
  exportCsv(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.exportInventoryItemsCsv(req as never, res as never);
  }

  /** GET /inventory/items (getInventoryItems). */
  @Get([INVENTORY_ITEMS_ROUTES.admin, INVENTORY_ITEMS_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getInventoryItems(req as never, res as never);
  }

  /** POST /inventory/items (createInventoryItem). */
  @Post([INVENTORY_ITEMS_ROUTES.admin, INVENTORY_ITEMS_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createInventoryItem(req as never, res as never);
  }

  /** GET /inventory/items/:itemId/usages (getInventoryUsages). */
  @Get([INVENTORY_ITEM_USAGES_ROUTES.admin, INVENTORY_ITEM_USAGES_ROUTES.manager])
  listUsages(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getInventoryUsages(req as never, res as never);
  }

  /** POST /inventory/items/:itemId/usages/preview (previewInventoryUsage). */
  @Post([INVENTORY_ITEM_USAGE_PREVIEW_ROUTES.admin, INVENTORY_ITEM_USAGE_PREVIEW_ROUTES.manager])
  previewUsage(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.previewInventoryUsage(req as never, res as never);
  }

  /** POST /inventory/items/:itemId/usages (recordInventoryUsage). */
  @Post([INVENTORY_ITEM_USAGES_ROUTES.admin, INVENTORY_ITEM_USAGES_ROUTES.manager])
  recordUsage(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordInventoryUsage(req as never, res as never);
  }

  /** POST /inventory/items/:itemId/adjustments, after the chain's checkRole([ADMIN, MANAGER]) (recordInventoryAdjustment). */
  @Post([INVENTORY_ITEM_ADJUSTMENTS_ROUTES.admin, INVENTORY_ITEM_ADJUSTMENTS_ROUTES.manager])
  recordAdjustment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordInventoryAdjustment(req as never, res as never);
  }

  /** GET /inventory/items/:itemId/history (getInventoryItemHistory). */
  @Get([INVENTORY_ITEM_HISTORY_ROUTES.admin, INVENTORY_ITEM_HISTORY_ROUTES.manager])
  history(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getInventoryItemHistory(req as never, res as never);
  }

  /** POST /inventory/items/:itemId/stock-in (recordInventoryStockIn). */
  @Post([INVENTORY_ITEM_STOCK_IN_ROUTES.admin, INVENTORY_ITEM_STOCK_IN_ROUTES.manager])
  stockIn(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordInventoryStockIn(req as never, res as never);
  }

  /** GET /inventory/items/:itemId/batches (getInventoryItemBatches). */
  @Get([INVENTORY_ITEM_BATCHES_ROUTES.admin, INVENTORY_ITEM_BATCHES_ROUTES.manager])
  listBatches(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getInventoryItemBatches(req as never, res as never);
  }

  /** PATCH /inventory/items/:itemId/batches/:batchId/cost (setInventoryBatchCost). */
  @Patch([INVENTORY_ITEM_BATCH_COST_ROUTES.admin, INVENTORY_ITEM_BATCH_COST_ROUTES.manager])
  setBatchCost(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.setInventoryBatchCost(req as never, res as never);
  }

  /** GET /inventory/items/:itemId (getInventoryItemById). */
  @Get([INVENTORY_ITEM_BY_ID_ROUTES.admin, INVENTORY_ITEM_BY_ID_ROUTES.manager])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getInventoryItemById(req as never, res as never);
  }

  /** PUT /inventory/items/:itemId (updateInventoryItem). */
  @Put([INVENTORY_ITEM_BY_ID_ROUTES.admin, INVENTORY_ITEM_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateInventoryItem(req as never, res as never);
  }

  /** DELETE /inventory/items/:itemId (deleteInventoryItem). */
  @Delete([INVENTORY_ITEM_BY_ID_ROUTES.admin, INVENTORY_ITEM_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteInventoryItem(req as never, res as never);
  }
}
