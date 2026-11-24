import type {
  FinancialPaymentDetail,
  InvoiceRow,
} from "@/app/dashboard/admin/financial/_components/types";
import type { InvoicePdfData } from "@/components/pdf-html";

const today = new Date();
const dueDate = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
const periodStart = new Date(today.getFullYear(), today.getMonth(), 1);
const periodEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);

export const PREVIEW_INVOICE: InvoicePdfData = {
  id: "preview-invoice",
  invoiceNumber: "INV-26-4829",
  totalAmount: 1850,
  paidAmount: 0,
  balance: 1850,
  status: "PENDING",
  rentPeriod: today.toLocaleString("en-US", { month: "long", year: "numeric" }),
  dueDate: dueDate.toISOString(),
  periodStartDate: periodStart.toISOString(),
  periodEndDate: periodEnd.toISOString(),
  invoiceDate: today.toISOString(),
  notes: "Rent for the upcoming month — please remit by the due date.",
  tenant: {
    id: "preview-tenant",
    displayName: "Jordan Rivera",
    contactEmail: "jordan.rivera@example.com",
    contactPhone: "+254 700 123 456",
  },
  unit: {
    id: "preview-unit",
    unitNumber: "B-204",
    building: { id: "preview-building", name: "Riverside Towers" },
  },
  lease: { id: "preview-lease", contractNumber: "LSE-001" },
  payments: [],
};

export const PREVIEW_PAYMENT: FinancialPaymentDetail = {
  id: "preview-payment",
  amount: 1850,
  billedAmount: 1850,
  receiptNumber: "RCPT-2024-0298",
  paymentMonth: today.toLocaleString("en-US", { month: "long", year: "numeric" }),
  paymentPeriod: null,
  paidAt: today.toISOString(),
  status: "PAID",
  notes: "Paid in full via bank transfer.",
  discountType: "NONE",
  discountValue: null,
  tenant: {
    id: "preview-tenant",
    displayName: "Jordan Rivera",
    contactEmail: "jordan.rivera@example.com",
    contactPhone: "+254 700 123 456",
  },
  unit: {
    id: "preview-unit",
    unitNumber: "B-204",
    building: { id: "preview-building", name: "Riverside Towers" },
  },
  account: { id: "preview-account", name: "Operations · Bank", type: "BANK" },
  paymentMethod: { id: "preview-method", name: "Bank Transfer" },
  invoice: {
    id: "preview-invoice",
    invoiceNumber: "INV-26-4829",
    balance: 0,
    status: "PAID",
  },
  recordedBy: {
    id: "preview-user",
    name: "Admin Staff",
    email: "admin@example.com",
  },
};

export const PREVIEW_INVOICE_TYPED: InvoiceRow = PREVIEW_INVOICE;
