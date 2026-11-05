import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { UserRole } from "@prisma/client";
import {
  getUtilityDashboard,
  getUtilitySettings,
  updateUtilitySettings,
  listPropertyBuildings,
  listOccupiedUnitsForBilling,
  getUnitBillingContext,
  getUnitPendingBills,
  listMyUtilityCompanies,
  setMyActiveUtilityCompany,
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
import settingsIntegrationRoutes from "./settings-integration.Routes";
import pdfRoutes from "./pdf.Routes";

const router = Router();

router.use(authenticate);
router.use(requireWritableCompany);
router.use(checkRole([UserRole.UTILITY_ADMIN]));

router.get("/my-companies", listMyUtilityCompanies);
router.put("/active-company", setMyActiveUtilityCompany);

router.get("/dashboard", getUtilityDashboard);
router.get("/settings", getUtilitySettings);
router.put("/settings", updateUtilitySettings);
router.use("/settings", settingsIntegrationRoutes);
router.use("/settings/pdf", pdfRoutes);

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
