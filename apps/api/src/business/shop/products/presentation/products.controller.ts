import { Controller, Delete, Get, Inject, Patch, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { SHOP_PRODUCT_HANDLERS, type ShopProductHandlers } from "../application/products";
import {
  PRODUCTS_ROUTES,
  PRODUCT_ADJUSTMENTS_ROUTES,
  PRODUCT_BATCHES_ROUTES,
  PRODUCT_BATCH_COST_ROUTES,
  PRODUCT_BY_ID_ROUTES,
  PRODUCT_HISTORY_ROUTES,
  PRODUCT_STOCK_IN_ROUTES,
} from "./products.routes";

/**
 * THE SHOP PRODUCTS ON NESTJS (ADR-060): every route of Product.Routes.ts, which is deleted, on both mounts. The order
 * below is the router's own.
 */
@Controller()
export class ShopProductsController {
  constructor(@Inject(SHOP_PRODUCT_HANDLERS) private readonly handlers: ShopProductHandlers) {}

  /** GET /pos/products (getSaleProducts). */
  @Get([PRODUCTS_ROUTES.admin, PRODUCTS_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSaleProducts(req as never, res as never);
  }

  /** POST /pos/products (createSaleProduct). */
  @Post([PRODUCTS_ROUTES.admin, PRODUCTS_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createSaleProduct(req as never, res as never);
  }

  /** POST /pos/products/:productId/stock-in (recordSaleProductStockIn). */
  @Post([PRODUCT_STOCK_IN_ROUTES.admin, PRODUCT_STOCK_IN_ROUTES.manager])
  stockIn(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordSaleProductStockIn(req as never, res as never);
  }

  /** GET /pos/products/:productId/batches (getSaleProductBatches). */
  @Get([PRODUCT_BATCHES_ROUTES.admin, PRODUCT_BATCHES_ROUTES.manager])
  listBatches(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSaleProductBatches(req as never, res as never);
  }

  /** PATCH /pos/products/:productId/batches/:batchId/cost (setSaleProductBatchCost). */
  @Patch([PRODUCT_BATCH_COST_ROUTES.admin, PRODUCT_BATCH_COST_ROUTES.manager])
  setBatchCost(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.setSaleProductBatchCost(req as never, res as never);
  }

  /** POST /pos/products/:productId/adjustments, after the chain's checkRole([ADMIN, MANAGER]) (recordSaleProductAdjustment). */
  @Post([PRODUCT_ADJUSTMENTS_ROUTES.admin, PRODUCT_ADJUSTMENTS_ROUTES.manager])
  recordAdjustment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordSaleProductAdjustment(req as never, res as never);
  }

  /** GET /pos/products/:productId/history (getSaleProductHistory). */
  @Get([PRODUCT_HISTORY_ROUTES.admin, PRODUCT_HISTORY_ROUTES.manager])
  history(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSaleProductHistory(req as never, res as never);
  }

  /** GET /pos/products/:productId (getSaleProductById). */
  @Get([PRODUCT_BY_ID_ROUTES.admin, PRODUCT_BY_ID_ROUTES.manager])
  byId(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSaleProductById(req as never, res as never);
  }

  /** PUT /pos/products/:productId (updateSaleProduct). */
  @Put([PRODUCT_BY_ID_ROUTES.admin, PRODUCT_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateSaleProduct(req as never, res as never);
  }

  /** DELETE /pos/products/:productId (deleteSaleProduct). */
  @Delete([PRODUCT_BY_ID_ROUTES.admin, PRODUCT_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteSaleProduct(req as never, res as never);
  }
}
