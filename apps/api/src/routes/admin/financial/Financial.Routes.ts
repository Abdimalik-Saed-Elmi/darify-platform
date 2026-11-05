import { Router } from "express";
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
