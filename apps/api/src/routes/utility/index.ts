import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { UserRole } from "@prisma/client";
import {
  listPropertyBuildings,
  listOccupiedUnitsForBilling,
  getUnitBillingContext,
  getUnitPendingBills,
} from "@/controller/utility/UtilityPortalController";
import {
  listUtilityBills,
  createUtilityBill,
  createBulkUtilityBills,
  getUtilityBill,
  updateUtilityBill,
  sendUtilityBill,
  markUtilityBillPaid,
  deleteUtilityBill,
} from "@/controller/utility/UtilityBillController";
import {
  getUtilityBillReminderContextHandler,
  getUtilityBillSendContextHandler,
  sendUtilityBillReminderHandler,
} from "@/controller/utility/UtilityBillReminderController";
import {
  getUnitStatementReminderContextHandler,
  sendUnitPendingStatementHandler,
} from "@/controller/utility/UnitStatementReminderController";

const router = Router();

router.use(authenticate);
router.use(requireWritableCompany);
router.use(checkRole([UserRole.UTILITY_ADMIN]));

// /my-companies, /active-company and every /settings route: #233 (P2-19) - on NestJS (src/business/utility/portal-settings, bound
// by src/routes/nest/binders/portal-settings.ts behind these same three guards).
// ADR-060: GET /dashboard is served by NestJS (src/routes/nest/binders/reports.ts).

router.get("/property/buildings", listPropertyBuildings);
router.get("/occupied-units", listOccupiedUnitsForBilling);
router.get("/units/:unitId/pending-bills", getUnitPendingBills);
router.get(
  "/units/:unitId/statement-reminder-context",
  getUnitStatementReminderContextHandler,
);
router.post(
  "/units/:unitId/send-pending-statement",
  sendUnitPendingStatementHandler,
);
router.get("/units/:unitId/billing-context", getUnitBillingContext);

router.get("/bills", listUtilityBills);
router.post("/bills/bulk", createBulkUtilityBills);
router.post("/bills", createUtilityBill);
router.get("/bills/:billId", getUtilityBill);
router.put("/bills/:billId", updateUtilityBill);
router.post("/bills/:billId/send", sendUtilityBill);
router.post("/bills/:billId/mark-paid", markUtilityBillPaid);
router.get("/bills/:billId/send-context", getUtilityBillSendContextHandler);
router.get("/bills/:billId/reminder-context", getUtilityBillReminderContextHandler);
router.post("/bills/:billId/send-reminder", sendUtilityBillReminderHandler);
router.delete("/bills/:billId", deleteUtilityBill);

export default router;
