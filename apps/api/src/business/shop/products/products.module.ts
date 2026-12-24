import { Module, type DynamicModule } from "@nestjs/common";
import {
  createSaleProduct,
  deleteSaleProduct,
  getSaleProductBatches,
  getSaleProductById,
  getSaleProductHistory,
  getSaleProducts,
  recordSaleProductAdjustment,
  recordSaleProductStockIn,
  setSaleProductBatchCost,
  updateSaleProduct,
} from "@/controller/admin/pos/ProductController";
import { SHOP_PRODUCT_HANDLERS, type ShopProductHandlers } from "./application/products";
import { ShopProductsController } from "./presentation/products.controller";

/** The handlers, bound to the port by token. */
export const shopProductHandlers: ShopProductHandlers = {
  getSaleProducts,
  createSaleProduct,
  recordSaleProductStockIn,
  getSaleProductBatches,
  setSaleProductBatchCost,
  recordSaleProductAdjustment,
  getSaleProductHistory,
  getSaleProductById,
  updateSaleProduct,
  deleteSaleProduct,
} as unknown as ShopProductHandlers;

/**
 * THE SHOP PRODUCTS MODULE (ADR-060). It registers the routes and nothing in front of them: each mount's guard chain, and
 * checkRole on the adjustments, are the composition root's, exactly as the Express router file and its mounts owned them.
 */
@Module({})
export class ShopProductsModule {
  static register(): DynamicModule {
    return {
      module: ShopProductsModule,
      controllers: [ShopProductsController],
      providers: [{ provide: SHOP_PRODUCT_HANDLERS, useValue: shopProductHandlers }],
    };
  }
}
