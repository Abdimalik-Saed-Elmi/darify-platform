import { Router } from "express";
import {
  createSupplier,
  getSuppliers,
  updateSupplier,
} from "@/controller/admin/supplier/SupplierController";

/**
 * A Company's Suppliers. Mounted for admins and managers: whoever records a
 * Stock In can pick a Supplier or add one inline.
 */
const SupplierRoute = Router({ mergeParams: true });

SupplierRoute.get("/", getSuppliers);
SupplierRoute.post("/", createSupplier);
SupplierRoute.patch("/:supplierId", updateSupplier);

export default SupplierRoute;
