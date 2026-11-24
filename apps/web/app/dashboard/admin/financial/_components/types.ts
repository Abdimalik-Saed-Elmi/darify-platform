import type { ChargeType } from "@/lib/charges";
import type { InvoiceUtilityCharge } from "@/lib/utility-readings";
import type { InvoiceRentPeriod } from "@/lib/billing-period";

export type AccountRow = {
  id: string;
  name: string;
  code?: string | null;
  /** Cash & Bank Account kind; ASSET/LIABILITY/INCOME/EXPENSE are legacy values. */
  type:
    | "CASH"
    | "MOBILE_MONEY"
    | "BANK"
    | "ASSET"
    | "LIABILITY"
    | "INCOME"
    | "EXPENSE";
  balance: number;
  /** What the account held on openingDate; null until set (accounts created before Opening Balances). */
  openingBalance?: number | null;
  openingDate?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  description?: string | null;
  isActive: boolean;
};

export type PaymentMethodRow = {
  id: string;
  name: string;
  description?: string | null;
  isActive: boolean;
};

export type InvoiceRow = {
  id: string;
  invoiceNumber: string;
  totalAmount: number;
  /** Period rent portion; may be null on legacy invoices. */
  rentAmount?: number | null;
  /** Security deposit portion when includesSecurityDeposit. */
  securityDepositAmount?: number | null;
  includesSecurityDeposit?: boolean;
  /** In-house Utility Charges carried on this invoice. */
  waterAmount?: number | null;
  electricityAmount?: number | null;
  wasteAmount?: number | null;
  /** Electricity/water/waste lines with Meter Readings (invoice detail only). */
  utilityCharges?: InvoiceUtilityCharge[] | null;
  /** Amount of each charge on the invoice (server-computed). */
  charges?: Partial<Record<ChargeType, number>> | null;
  /** Collected per charge via linked payments (server-computed). */
  collected?: Partial<Record<ChargeType, number>> | null;
  paidAmount: number;
  balance: number;
  status: "PENDING" | "PARTIALLY_PAID" | "PAID" | "OVERDUE" | "CANCELLED";
  /**
   * Rent collected via linked payments (stored allocatedRent or rent-first).
   * Same computation as Dashboard / Rent Collection — prefer over rent-first on paidAmount.
   */
  collectedRent?: number | null;
  /** Security deposit collected via linked payments (same source as collectedRent). */
  collectedDeposit?: number | null;
  rentPeriod: string;
  dueDate: string;
  periodStartDate: string;
  periodEndDate: string;
  /** Rent lines when the invoice carries several rent periods (back rent + current). */
  rentPeriods?: InvoiceRentPeriod[] | null;
  invoiceDate: string;
  notes?: string | null;
  allowWaafiPay?: boolean;
  updatedAt?: string;
  tenant: {
    id: string;
    displayName?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
  };
  unit: {
    id: string;
    unitNumber: string;
    building: { id: string; name: string };
  };
  lease?: {
    id: string;
    contractNumber?: string | null;
    paymentFrequency?: string | null;
  } | null;
};

/** Months covered by a PaymentFrequency / invoice rentPeriod value. */
export function rentPeriodMonths(period: string | null | undefined): number | null {
  switch (period) {
    case "WEEKLY":
      return null;
    case "MONTHLY":
      return 1;
    case "QUARTERLY":
      return 3;
    case "SEMI_ANNUALLY":
      return 6;
    case "ANNUALLY":
      return 12;
    default:
      return null;
  }
}

export const RENT_PERIOD_LABELS: Record<string, string> = {
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  SEMI_ANNUALLY: "Semi-annually",
  ANNUALLY: "Annually",
  CUSTOM: "Custom",
};

/** e.g. "Every 3 months" or "Quarterly · 3 months" */
export function formatRentPeriodWithMonths(
  period: string | null | undefined,
  billingPeriodMonths?: number | null,
): string {
  if (billingPeriodMonths != null && billingPeriodMonths >= 1) {
    return billingPeriodMonths === 1
      ? "Every 1 month"
      : `Every ${billingPeriodMonths} months`;
  }
  if (!period) return "—";
  const label = RENT_PERIOD_LABELS[period] ?? period;
  const months = rentPeriodMonths(period);
  if (months == null) return label;
  return `${label} · ${months} ${months === 1 ? "month" : "months"}`;
}

/** Period rent = monthly × frequency months (or explicit N). */
export function periodRentAmount(
  rentAmount: number,
  frequencyOrMonths: string | number | null | undefined,
): number {
  const months =
    typeof frequencyOrMonths === "number"
      ? frequencyOrMonths
      : rentPeriodMonths(frequencyOrMonths);
  const amount = months != null ? rentAmount * months : rentAmount;
  return Math.round(amount * 100) / 100;
}

export type InvoiceKpis = {
  total: number;
  pending: number;
  overdue: number;
  paid: number;
  partiallyPaid: number;
  amountOutstanding: number;
};

export type FinancialPaymentRow = {
  id: string;
  amount: number;
  billedAmount?: number | null;
  /** User-selected rent portion when recorded (optional). */
  allocatedRent?: number | null;
  /** User-selected deposit portion when recorded (optional). */
  allocatedDeposit?: number | null;
  /** Resolved rent split from list API (stored or heuristic). */
  rentAllocated?: number | null;
  /** Resolved deposit split from list API (stored or heuristic). */
  depositAllocated?: number | null;
  allocatedWater?: number | null;
  allocatedElectricity?: number | null;
  allocatedWaste?: number | null;
  /** Resolved per-charge split from list/detail API. */
  chargeAllocations?: Partial<Record<ChargeType, number>> | null;
  receiptNumber: string;
  paymentMonth: string;
  paymentPeriod?: string | null;
  paidAt: string;
  status: "PAID" | "PARTIAL" | "REFUNDED";
  /** Cancelled by a Reversal: kept and shown as Cancelled, counted nowhere. */
  isCancelled?: boolean;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  /** WaafiPay / gateway id — cancel is blocked while present and not refunded (refund instead). */
  gatewayReference?: string | null;
  tenant: {
    id: string;
    displayName?: string | null;
  };
  unit?: {
    id: string;
    unitNumber: string;
    building: { id: string; name: string };
  } | null;
  account: { id: string; name: string };
  paymentMethod: { id: string; name: string };
  invoice?: {
    id: string;
    invoiceNumber: string;
    balance: number;
    status: string;
    totalAmount?: number;
    paidAmount?: number;
    rentAmount?: number | null;
    securityDepositAmount?: number | null;
    includesSecurityDeposit?: boolean;
    waterAmount?: number | null;
    electricityAmount?: number | null;
    wasteAmount?: number | null;
  } | null;
  ownerAccount?: {
    owner: { id: string; name: string; email: string };
    creditedAmount: number;
    feesTotal: number;
    netAmount: number;
  } | null;
};

export type FinancialPaymentDetail = FinancialPaymentRow & {
  notes?: string | null;
  gatewayReference?: string | null;
  discountType?: "NONE" | "FIXED" | "PERCENTAGE";
  discountValue?: number | null;
  createdAt?: string;
  waafiRefund?: {
    canRefund: boolean;
    referenceId?: string;
    waafiStatus?: string;
    refundableAmount?: number;
  };
  tenant: {
    id: string;
    displayName?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
  };
  account: { id: string; name: string; type?: string };
  recordedBy?: { id: string; name: string; email: string } | null;
};

export const PAYMENT_STATUS_LABELS: Record<FinancialPaymentRow["status"], string> = {
  PAID: "Paid",
  PARTIAL: "Partial",
  REFUNDED: "Refunded",
};

/** Tone for a Payment cancelled by a Reversal. */
export const CANCELLED_TONE = "bg-rose-50 text-rose-700 ring-1 ring-rose-600/15 line-through decoration-rose-400/60";

export type ExpenseRow = {
  id: string;
  title: string;
  amount: number;
  description?: string | null;
  createdAt: string;
  /** The day the money was spent; null on Expenses from before the books (read createdAt). */
  expenseDate?: string | null;
  buildingId?: string | null;
  categoryId: string;
  category: { id: string; name: string };
  building?: { id: string; name: string } | null;
  account?: { id: string; name: string } | null;
  accountId?: string | null;
  supplierId?: string | null;
  supplier?: { id: string; name: string } | null;
  unitId?: string | null;
  unit?: { id: string; unitNumber: string } | null;
  /** Owner-chargeable: posted to the Unit's Owner as an Owner Charge. */
  isOwnerChargeable?: boolean;
  maintenanceRequestId?: string | null;
  maintenanceRequest?: { id: string; title: string; status?: string } | null;
  /** Cancelled by a Reversal: kept and shown as Cancelled, counted nowhere. */
  cancelledAt?: string | null;
  cancelReason?: string | null;
};

export type ExpenseCategoryRow = {
  id: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  isDeleted: boolean;
  expenseCount?: number;
  /** The expense Ledger Account it posts to (an Expense Category is an expense Ledger Account). */
  ledgerAccount?: { id: string; name: string; code: string | null; isActive: boolean } | null;
};

export type BankDepositRow = {
  id: string;
  amount: number;
  depositedAt: string;
  referenceNumber?: string | null;
  notes?: string | null;
  fromAccount?: { id: string; name: string } | null;
  toAccount: { id: string; name: string };
};

export type ReminderChannel = "sms" | "whatsapp" | "email";

export type ReceiptMergeVars = {
  tenantName: string;
  paidAmount: string;
  remainingBalance: string;
  receiptNumber: string;
  invoiceNumber: string;
  property: string;
  unit: string;
  company: string;
  companyLogo: string;
  paymentDate: string;
  notes: string;
  year: string;
  periodLabel: string;
};

export type ReminderMergeVars = {
  tenantName: string;
  amount: string;
  totalAmount: string;
  paidAmount: string;
  remainingBalance: string;
  dueDate: string;
  periodLabel: string;
  property: string;
  unit: string;
  invoiceNumber: string;
  company: string;
  companyLogo: string;
  notes: string;
  year: string;
};

export type ReceiptContext = {
  payment: {
    id: string;
    receiptNumber: string;
    amount: number;
    paidAt: string;
    status: string;
    notes?: string | null;
  };
  invoice: {
    id: string;
    invoiceNumber: string;
    balance: number;
  } | null;
  tenant: {
    id: string;
    displayName: string;
    contactPhone: string | null;
    contactEmail: string | null;
  };
  property: string;
  unit: string;
  companyName: string;
  companyLogo?: string;
  currency: string;
  mergeVars?: ReceiptMergeVars;
  channels: {
    sms: { configured: boolean; hasPhone: boolean };
    whatsapp: { configured: boolean; hasPhone: boolean };
    email: { configured: boolean; hasEmail: boolean };
  };
  templates: {
    sms: string;
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
  };
  preview: {
    sms: string;
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
  };
};

export type ReminderContext = {
  invoice: {
    id: string;
    invoiceNumber: string;
    balance: number;
    paidAmount?: number;
    totalAmount?: number;
    dueDate: string;
    periodStartDate?: string;
    periodEndDate?: string;
    notes?: string | null;
    status: string;
  };
  tenant: {
    id: string;
    displayName: string;
    contactPhone: string | null;
    contactEmail: string | null;
  };
  property: string;
  unit: string;
  companyName: string;
  companyLogo?: string;
  currency: string;
  mergeVars?: ReminderMergeVars;
  channels: {
    sms: { configured: boolean; hasPhone: boolean };
    whatsapp: { configured: boolean; hasPhone: boolean };
    email: { configured: boolean; hasEmail: boolean };
  };
  templates: {
    sms: string;
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
  };
  preview: {
    sms: string;
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
  };
};

export const INVOICE_STATUS_LABELS: Record<InvoiceRow["status"], string> = {
  PENDING: "Unpaid",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
  /** Same primary label as Unpaid; pair with Overdue badge via isInvoiceOverdue. */
  OVERDUE: "Unpaid",
  CANCELLED: "Cancelled",
};

/** List/filter status options (Unpaid = PENDING + OVERDUE). */
export const INVOICE_FILTER_STATUS_OPTIONS = [
  { value: "UNPAID", label: "Unpaid" },
  { value: "PARTIALLY_PAID", label: "Partially paid" },
  { value: "PAID", label: "Paid" },
  { value: "PAID_OR_PARTIAL", label: "Paid / Partial" },
] as const;

export type InvoiceFilterStatus =
  (typeof INVOICE_FILTER_STATUS_OPTIONS)[number]["value"];

export function invoiceFilterStatusLabel(status: string): string | undefined {
  if (status === "UNPAID" || status === "PENDING" || status === "OVERDUE") {
    return "Unpaid";
  }
  if (status === "PAID_OR_PARTIAL") {
    return "Paid / Partial";
  }
  return INVOICE_STATUS_LABELS[status as InvoiceRow["status"]];
}

export const ACCOUNT_TYPE_LABELS: Record<AccountRow["type"], string> = {
  CASH: "Cash box",
  MOBILE_MONEY: "Mobile money",
  BANK: "Bank account",
  // Legacy accounting types (not offered for new Cash & Bank Accounts).
  ASSET: "Other",
  LIABILITY: "Other",
  INCOME: "Other",
  EXPENSE: "Other",
};

/** Kinds offered when creating or editing a Cash & Bank Account. */
export const MONEY_ACCOUNT_KIND_OPTIONS: Array<{
  value: "CASH" | "MOBILE_MONEY" | "BANK";
  label: string;
}> = [
  { value: "CASH", label: "Cash box" },
  { value: "MOBILE_MONEY", label: "Mobile money (EVC, eDahab)" },
  { value: "BANK", label: "Bank account" },
];

export { formatMoney } from "../../reports/_components/types";

/** Overdue indicator — never used as the primary status label. */
export function isInvoiceOverdue(
  status: InvoiceRow["status"] | string,
  dueDate?: string | Date | null,
): boolean {
  if (status === "OVERDUE") return true;
  if (status === "PAID" || status === "CANCELLED") return false;
  if (!dueDate) return false;
  const due = dueDate instanceof Date ? dueDate : new Date(dueDate);
  if (Number.isNaN(due.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueDay = new Date(due);
  dueDay.setHours(0, 0, 0, 0);
  return (
    (status === "PENDING" || status === "PARTIALLY_PAID") && dueDay < today
  );
}

export function invoiceStatusTone(
  status: InvoiceRow["status"] | string,
): string {
  switch (status) {
    case "PAID":
      return "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15";
    case "PARTIALLY_PAID":
      return "bg-orange-100 text-orange-800 ring-1 ring-orange-600/20";
    case "OVERDUE":
    case "PENDING":
      return "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15";
    case "CANCELLED":
      return "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15";
    default:
      return "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15";
  }
}

export function paymentStatusTone(status: FinancialPaymentRow["status"]): string {
  if (status === "PAID") {
    return "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15";
  }
  if (status === "REFUNDED") {
    return "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15";
  }
  return "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15";
}
