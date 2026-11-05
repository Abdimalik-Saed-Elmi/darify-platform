import { Router } from "express";
import {
  getSupplierAccount,
  getSupplierAccounts,
  postCancelSupplierBill,
  postCancelSupplierPayment,
  postSupplierBill,
  postSupplierPayment,
  postSupplierPayout,
} from "@/controller/admin/supplier/SupplierAccountController";

/**
 * Supplier accounts: Supplier profiles with what is owed (Supplier Bills and
 * Bulk Utility Bills), payments from Cash & Bank, and statements. Admins only.
 */
const SupplierAccountRoute = Router({ mergeParams: true });

SupplierAccountRoute.get("/", getSupplierAccounts);
SupplierAccountRoute.post("/bills/:billId/payments", postSupplierPayment);
SupplierAccountRoute.post("/bills/:billId/cancel", postCancelSupplierBill);
SupplierAccountRoute.post("/payments/:paymentId/cancel", postCancelSupplierPayment);
SupplierAccountRoute.get("/:supplierId", getSupplierAccount);
SupplierAccountRoute.post("/:supplierId/bills", postSupplierBill);
SupplierAccountRoute.post("/:supplierId/payouts", postSupplierPayout);

export default SupplierAccountRoute;
