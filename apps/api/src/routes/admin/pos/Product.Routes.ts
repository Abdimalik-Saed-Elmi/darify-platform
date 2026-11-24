import { Router } from "express";
import { UserRole } from "@prisma/client";
import { checkRole } from "@/middlewares/roles";
import {
  createSaleProduct,
  createSaleProductCategory,
  deleteSaleProduct,
  deleteSaleProductCategory,
  getSaleProductBatches,
  getSaleProductById,
  getSaleProductCategories,
  getSaleProductHistory,
  getSaleProducts,
  recordSaleProductAdjustment,
  recordSaleProductStockIn,
  setSaleProductBatchCost,
  updateSaleProduct,
  updateSaleProductCategory,
} from "@/controller/admin/pos/ProductController";

const ProductRoute = Router({ mergeParams: true });

ProductRoute.get("/categories", getSaleProductCategories);
ProductRoute.post("/categories", createSaleProductCategory);
ProductRoute.put("/categories/:categoryId", updateSaleProductCategory);
ProductRoute.delete("/categories/:categoryId", deleteSaleProductCategory);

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
