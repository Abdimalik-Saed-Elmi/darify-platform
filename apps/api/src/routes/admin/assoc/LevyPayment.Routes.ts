import { Router } from "express";
import {
  correctLevyPayment,
  createLevyPayment,
  getAssociationArrears,
  getLevyPaymentReceipt,
  listAssociationLevyPayments,
  sendAssociationArrearsReminders,
} from "@/business/assoc/levy-payment.controller";
import { requireModule } from "@/middlewares/module-switch";

/** Brief 8 D: levy payments and arrears, under /associations/:associationId (beside section B's association routes). */
const router = Router({ mergeParams: true });

// Section F's switch: every levy route answers 403 MODULE_DISABLED until assoc is switched on.
router.use(requireModule("assoc"));

router.get("/levy-payments", listAssociationLevyPayments);
router.post("/levy-payments", createLevyPayment);
router.post("/levy-payments/:levyPaymentId/correct", correctLevyPayment);
router.get("/levy-payments/:levyPaymentId/receipt", getLevyPaymentReceipt); // brief 9 AS (R6-D-3)
router.get("/arrears", getAssociationArrears);
router.post("/arrears/send-reminders", sendAssociationArrearsReminders);

export default router;
