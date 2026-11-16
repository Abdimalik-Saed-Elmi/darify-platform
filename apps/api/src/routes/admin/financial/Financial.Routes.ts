import { Router } from "express";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
import {
  listAccounts,
  getAccountById,
  createAccount,
  updateAccount,
  deleteAccount,
  setAccountOpeningBalance,
} from "@/controller/admin/financial/AccountController";
import {
  listPaymentMethods,
  createPaymentMethod,
  updatePaymentMethod,
  deletePaymentMethod,
} from "@/controller/admin/financial/PaymentMethodController";
import {
  getInvoiceKpis,
  listInvoices,
  getInvoiceById,
  createInvoice,
  updateInvoice,
  cancelInvoice,
  deleteInvoice,
  autoGenerateInvoices,
  bulkInvoiceGeneratePreview,
  bulkInvoiceGenerate,
  getInvoiceReminderContextHandler,
  sendInvoiceReminderHandler,
} from "@/controller/admin/financial/InvoiceController";
import {
  adminGetWaafiPaymentStatus,
  adminCancelWaafiPayment,
  adminPayInvoiceWaafi,
  getWaafiPayAvailability,
} from "@/controller/admin/financial/WaafiPayInvoiceController";
import {
  listPayments,
  getPaymentById,
  createPayment,
  createBulkPayments,
  cancelPayment,
  refundWaafiPayment,
  getTenantPaymentContext,
  getPaymentReceiptContextHandler,
  sendPaymentReceiptHandler,
} from "@/controller/admin/financial/PaymentController";
import {
  listBankDeposits,
  createBankDeposit,
  deleteBankDeposit,
} from "@/controller/admin/financial/BankDepositController";

import {
  createUtilityCharge,
  createUtilityChargesBulk,
  deleteUtilityCharge,
  getMeterReport,
  invoicePendingCharges,
  listUtilityChargeUnits,
  listUtilityCharges,
} from "@/controller/admin/financial/UtilityChargeController";

import {
  cancelOwnerInvoiceHandler,
  cancelOwnerInvoicePaymentHandler,
  createOwnerInvoiceHandler,
  generateOwnerInvoicesHandler,
  getOwnerInvoiceById,
  getOwnerInvoiceDraft,
  getOwnerInvoiceKpis,
  getOwnerInvoiceMessageContextHandler,
  getOwnerInvoicePaymentById,
  getOwnerReceiptMessageContextHandler,
  listOwnerInvoicePayments,
  listOwnerInvoices,
  previewGenerateOwnerInvoices,
  recordOwnerInvoicePaymentHandler,
  sendOwnerInvoiceHandler,
  sendOwnerReceiptHandler,
} from "@/controller/admin/financial/OwnerInvoiceController";

const financialRoutes = Router();

/* ==========================================================================================
 * THE PROPERTY MANAGEMENT WRITE GATE, INSIDE THIS ROUTER (the owner, 16 November 2026, 23:25).
 *
 * /financial was the one mount left out when the write gate was built at 20:30, because a gate on
 * the whole mount would have stopped an association-only company recording its own bank deposit.
 * He gave the line to cut on:
 *
 *   "Anything the books need to exist is core. Anything that bills a tenant is Property Management.
 *    A bank deposit, a payment method, an account - core; an invoice or a tenant payment - PM."
 *
 * 62 routes here, 35 of them writes. The cut divides those 35 as 9 core and 26 Property Management:
 *
 *   CORE, ungated - the books cannot exist without them
 *     /accounts            4 writes   a Cash & Bank Account
 *     /payment-methods     3 writes   how money is taken
 *     /bank-deposits       2 writes   cash banked
 *
 *   PROPERTY MANAGEMENT, gated below - every one bills somebody
 *     /invoices                9 writes
 *     /payments                6 writes
 *     /utility-charges         4 writes
 *     /owner-invoices          5 writes
 *     /owner-invoice-payments  2 writes
 *
 * TWO JUDGEMENTS HIS THREE EXAMPLES DID NOT SETTLE, recorded here rather than left implicit:
 *
 *   OWNER INVOICES bill an OWNER, not a tenant, so his sentence does not reach them by its letter.
 *   They are Property Management's by its spirit and by the architecture: `OwnerInvoice`,
 *   `OwnerInvoiceLine` and `OwnerInvoicePayment` are all pm models in the area register, and an
 *   owner invoice is how a managing agent charges for managing - which is the business, not the
 *   books. An association-only company has no owner invoices to raise.
 *
 *   THE WAAFIPAY ROUTES (`/invoices/:id/pay-waafi`, the waafi cancel, the payment refund) are not a
 *   separate group: each hangs off an invoice or a payment and is gated with it. Paying an invoice is
 *   the invoice's business. `GET /waafipay/availability` is a read and is untouched.
 *
 * The gate is mounted per RESOURCE GROUP rather than per route, which is where the cut line actually
 * divides, and it lets every GET through. Mounted here, above the declarations, because express runs
 * middleware in declaration order: below them it would guard nothing.
 *
 * Verified route by route - not as one diff - by `pm-write-route-count.test.ts`, which walks the real
 * router and fails if any of the 26 is ungated OR if any of the 9 is gated. The second direction is
 * the one that matters: a gated bank deposit is an association-only company unable to bank its cash.
 * ========================================================================================== */
financialRoutes.use("/invoices", requirePmForWrites("/financial/invoices"));
financialRoutes.use("/payments", requirePmForWrites("/financial/payments"));
financialRoutes.use("/utility-charges", requirePmForWrites("/financial/utility-charges"));
financialRoutes.use("/owner-invoices", requirePmForWrites("/financial/owner-invoices"));
financialRoutes.use("/owner-invoice-payments", requirePmForWrites("/financial/owner-invoice-payments"));

// Cash & Bank Accounts
financialRoutes.get("/accounts", listAccounts);
financialRoutes.post("/accounts", createAccount);
financialRoutes.get("/accounts/:accountId", getAccountById);
financialRoutes.put("/accounts/:accountId", updateAccount);
financialRoutes.post("/accounts/:accountId/opening-balance", setAccountOpeningBalance);
financialRoutes.delete("/accounts/:accountId", deleteAccount);

// Payment methods
financialRoutes.get("/payment-methods", listPaymentMethods);
financialRoutes.post("/payment-methods", createPaymentMethod);
financialRoutes.put("/payment-methods/:methodId", updatePaymentMethod);
financialRoutes.delete("/payment-methods/:methodId", deletePaymentMethod);

// Invoices
financialRoutes.get("/invoices/kpis", getInvoiceKpis);
financialRoutes.get("/invoices/bulk-generate/preview", bulkInvoiceGeneratePreview);
financialRoutes.post("/invoices/bulk-generate", bulkInvoiceGenerate);
financialRoutes.post("/invoices/auto-generate", autoGenerateInvoices);
financialRoutes.get("/invoices", listInvoices);
financialRoutes.post("/invoices", createInvoice);
financialRoutes.get("/invoices/:invoiceId", getInvoiceById);
financialRoutes.put("/invoices/:invoiceId", updateInvoice);
financialRoutes.get(
  "/invoices/:invoiceId/reminder-context",
  getInvoiceReminderContextHandler,
);
financialRoutes.post(
  "/invoices/:invoiceId/send-reminder",
  sendInvoiceReminderHandler,
);
financialRoutes.post("/invoices/:invoiceId/cancel", cancelInvoice);
financialRoutes.delete("/invoices/:invoiceId", deleteInvoice);
financialRoutes.post("/invoices/:invoiceId/pay-waafi", adminPayInvoiceWaafi);
financialRoutes.get(
  "/invoices/:invoiceId/waafi-status/:referenceId",
  adminGetWaafiPaymentStatus,
);
financialRoutes.post(
  "/invoices/:invoiceId/waafi-cancel/:referenceId",
  adminCancelWaafiPayment,
);
financialRoutes.get("/waafipay/availability", getWaafiPayAvailability);

// Payments
financialRoutes.get("/payments", listPayments);
financialRoutes.post("/payments/bulk", createBulkPayments);
financialRoutes.post("/payments", createPayment);
financialRoutes.get("/payments/:paymentId", getPaymentById);
financialRoutes.post("/payments/:paymentId/cancel", cancelPayment);
financialRoutes.delete("/payments/:paymentId", cancelPayment);
financialRoutes.get(
  "/payments/:paymentId/receipt-context",
  getPaymentReceiptContextHandler,
);
financialRoutes.post(
  "/payments/:paymentId/send-receipt",
  sendPaymentReceiptHandler,
);
financialRoutes.post(
  "/payments/:paymentId/refund-waafi",
  refundWaafiPayment,
);
financialRoutes.get("/tenants/:tenantId/payment-context", getTenantPaymentContext);

// In-house Utility Charges (Meter Readings billed on Invoices)
financialRoutes.get("/utility-charges/units", listUtilityChargeUnits);
financialRoutes.get("/utility-charges/report", getMeterReport);
financialRoutes.get("/utility-charges", listUtilityCharges);
financialRoutes.post("/utility-charges/bulk", createUtilityChargesBulk);
financialRoutes.post("/utility-charges/invoice-pending", invoicePendingCharges);
financialRoutes.post("/utility-charges", createUtilityCharge);
financialRoutes.delete("/utility-charges/:chargeId", deleteUtilityCharge);

// Owner Invoices (owner service charge, ADR 0004) — separate from tenant Invoices
financialRoutes.get("/owner-invoices/kpis", getOwnerInvoiceKpis);
financialRoutes.get("/owner-invoices/draft", getOwnerInvoiceDraft);
financialRoutes.get("/owner-invoices/generate/preview", previewGenerateOwnerInvoices);
financialRoutes.post("/owner-invoices/generate", generateOwnerInvoicesHandler);
financialRoutes.get("/owner-invoices", listOwnerInvoices);
financialRoutes.post("/owner-invoices", createOwnerInvoiceHandler);
financialRoutes.get("/owner-invoices/:ownerInvoiceId", getOwnerInvoiceById);
financialRoutes.post("/owner-invoices/:ownerInvoiceId/cancel", cancelOwnerInvoiceHandler);
financialRoutes.post("/owner-invoices/:ownerInvoiceId/payments", recordOwnerInvoicePaymentHandler);
financialRoutes.get(
  "/owner-invoices/:ownerInvoiceId/message-context",
  getOwnerInvoiceMessageContextHandler,
);
financialRoutes.post("/owner-invoices/:ownerInvoiceId/send", sendOwnerInvoiceHandler);
financialRoutes.get("/owner-invoice-payments", listOwnerInvoicePayments);
financialRoutes.get("/owner-invoice-payments/:paymentId", getOwnerInvoicePaymentById);
financialRoutes.post(
  "/owner-invoice-payments/:paymentId/cancel",
  cancelOwnerInvoicePaymentHandler,
);
financialRoutes.get(
  "/owner-invoice-payments/:paymentId/message-context",
  getOwnerReceiptMessageContextHandler,
);
financialRoutes.post("/owner-invoice-payments/:paymentId/send", sendOwnerReceiptHandler);

// Bank deposits
financialRoutes.get("/bank-deposits", listBankDeposits);
financialRoutes.post("/bank-deposits", createBankDeposit);
financialRoutes.delete("/bank-deposits/:depositId", deleteBankDeposit);

export default financialRoutes;
