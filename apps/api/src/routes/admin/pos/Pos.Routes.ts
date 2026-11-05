import { Router } from "express";
import {
  createPosSale,
  getPosCatalog,
  getPosSaleById,
  getPosTenantLedger,
  getTenantUnitsForPos,
  listPosLedgers,
  listPosSales,
  recordPosTenantPayment,
  voidPosSale,
  removePosSale,
} from "@/controller/admin/pos/PosController";
import productRoutes from "./Product.Routes";

const PosRoute = Router({ mergeParams: true });

PosRoute.use("/products", productRoutes);

PosRoute.get("/catalog", getPosCatalog);
PosRoute.get("/tenant-units/:tenantId", getTenantUnitsForPos);

PosRoute.get("/sales", listPosSales);
PosRoute.post("/sales", createPosSale);
PosRoute.get("/sales/:saleId", getPosSaleById);
PosRoute.post("/sales/:saleId/void", voidPosSale);
PosRoute.delete("/sales/:saleId", removePosSale);

PosRoute.get("/ledger", listPosLedgers);
PosRoute.get("/ledger/:tenantId", getPosTenantLedger);
PosRoute.post("/ledger/:tenantId/payments", recordPosTenantPayment);

export default PosRoute;
