import { Router } from "express";
import { UserRole } from "@prisma/client";
import { checkRole } from "@/middlewares/roles";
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

const ProductRoute = Router({ mergeParams: true });

// #189: the four /categories routes are served by NestJS (src/business/shop/product-category).

ProductRoute.get("/", getSaleProducts);
ProductRoute.post("/", createSaleProduct);
ProductRoute.post("/:productId/stock-in", recordSaleProductStockIn);
ProductRoute.get("/:productId/batches", getSaleProductBatches);
ProductRoute.patch("/:productId/batches/:batchId/cost", setSaleProductBatchCost);
// Stock Adjustments: Building Managers and admins only.
ProductRoute.post(
  "/:productId/adjustments",
  checkRole([UserRole.ADMIN, UserRole.MANAGER]),
  recordSaleProductAdjustment,
);
ProductRoute.get("/:productId/history", getSaleProductHistory);
ProductRoute.get("/:productId", getSaleProductById);
ProductRoute.put("/:productId", updateSaleProduct);
ProductRoute.delete("/:productId", deleteSaleProduct);

export default ProductRoute;
