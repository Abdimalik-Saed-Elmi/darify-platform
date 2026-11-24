import { Router } from "express";
import {
  cancelBill,
  cancelPayment,
  createBill,
  getBill,
  getContext,
  listBills,
  payBill,
} from "@/controller/admin/utility/BulkUtilityBillController";

/** Bulk Utility Bills of in-house Utility Providers (admins only, like the books). */
const router = Router();

router.get("/context", getContext);
router.get("/", listBills);
router.post("/", createBill);
router.post("/payments/:paymentId/cancel", cancelPayment);
router.get("/:billId", getBill);
router.post("/:billId/payments", payBill);
router.post("/:billId/cancel", cancelBill);

export default router;
