import { Router } from "express";
import {
  exportPaymentsCsv,
  getPaymentById,
  listPayments,
} from "@/controller/global/billing/PaymentsController";

const router = Router();

router.get("/", listPayments);
router.get("/export", exportPaymentsCsv);
router.get("/:id", getPaymentById);

export default router;
