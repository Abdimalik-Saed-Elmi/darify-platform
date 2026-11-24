import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { UserRole } from "@prisma/client";
import {
  getPropertyOwnerDashboard,
  getPropertyOwnerMaintenanceById,
  getPropertyOwnerUnitById,
  listPropertyOwnerMaintenanceRequests,
  listPropertyOwnerUnits,
} from "@/controller/property-owner/PropertyOwnerController";
import { getPropertyOwnerFinancialsOverview } from "@/controller/property-owner/PropertyOwnerFinancialsController";
import {
  getMyOwnerInvoice,
  getMyOwnerInvoicePayment,
  getOwnerPortalPdfContext,
  listMyOwnerInvoicePayments,
  listMyOwnerInvoices,
} from "@/controller/property-owner/PropertyOwnerInvoiceController";

const router = Router();

router.use(authenticate);
router.use(requireWritableCompany);
router.use(checkRole([UserRole.PROPERTY_OWNER]));

router.get("/dashboard", getPropertyOwnerDashboard);
router.get("/financials", getPropertyOwnerFinancialsOverview);
router.get("/units", listPropertyOwnerUnits);
router.get("/units/:unitId", getPropertyOwnerUnitById);
router.get("/maintenance-requests", listPropertyOwnerMaintenanceRequests);
router.get("/maintenance-requests/:maintenanceId", getPropertyOwnerMaintenanceById);

// Owner Invoices (read-only) and their payments
router.get("/owner-invoices", listMyOwnerInvoices);
router.get("/owner-invoices/:ownerInvoiceId", getMyOwnerInvoice);
router.get("/owner-invoice-payments", listMyOwnerInvoicePayments);
router.get("/owner-invoice-payments/:paymentId", getMyOwnerInvoicePayment);
router.get("/pdf-context", getOwnerPortalPdfContext);

export default router;
