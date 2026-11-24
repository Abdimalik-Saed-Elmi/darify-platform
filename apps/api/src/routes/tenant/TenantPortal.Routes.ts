import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { UserRole } from "@prisma/client";
import {
  getTenantDashboard,
  getTenantLease,
  listTenantLeasePayments,
  listTenantLeases,
  listTenantLeaseSchedules,
  listTenantMaintenanceRequests,
  listTenantUtilityBills,
  getTenantUtilityBill,
} from "@/controller/tenant/TenantPortalController";
import {
  getTenantInvoice,
  getTenantWaafiPaymentStatus,
  cancelTenantWaafiPayment,
  listTenantInvoices,
  listTenantPayments,
  payTenantInvoiceWaafi,
} from "@/controller/tenant/TenantInvoiceController";

const router = Router();

router.use(authenticate);
router.use(requireWritableCompany);
router.use(checkRole([UserRole.TENANT]));

router.get("/dashboard", getTenantDashboard);
router.get("/leases", listTenantLeases);
router.get("/leases/:leaseId", getTenantLease);
router.get("/leases/:leaseId/schedules", listTenantLeaseSchedules);
router.get("/leases/:leaseId/payments", listTenantLeasePayments);
router.get("/maintenance-requests", listTenantMaintenanceRequests);
router.get("/utility-bills", listTenantUtilityBills);
router.get("/utility-bills/:billId", getTenantUtilityBill);
router.get("/invoices", listTenantInvoices);
router.get("/payments", listTenantPayments);
router.get("/invoices/:invoiceId", getTenantInvoice);
router.post("/invoices/:invoiceId/pay-waafi", payTenantInvoiceWaafi);
router.get(
  "/invoices/:invoiceId/waafi-status/:referenceId",
  getTenantWaafiPaymentStatus,
);
router.post(
  "/invoices/:invoiceId/waafi-cancel/:referenceId",
  cancelTenantWaafiPayment,
);

export default router;
