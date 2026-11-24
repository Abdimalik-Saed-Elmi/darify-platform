import { formatMoney as formatCompanyMoney } from "@/lib/money";
/** Shared lease / rent enums & labels for admin rental modules */

export type LeaseStatus =
  | "PENDING"
  | "ACTIVE"
  | "EXPIRED"
  | "TERMINATED"
  | "RENEWED"
  | "CANCELLED";

export type PaymentFrequency =
  | "WEEKLY"
  | "MONTHLY"
  | "QUARTERLY"
  | "SEMI_ANNUALLY"
  | "ANNUALLY"
  | "CUSTOM";

export type LeaseTenantRole =
  | "PRIMARY"
  | "CO_TENANT"
  | "GUARANTOR"
  | "OCCUPANT";

export type RentScheduleStatus =
  | "PENDING"
  | "PAID"
  | "PARTIALLY_PAID"
  | "OVERDUE"
  | "WAIVED";

/** Status of a Payment (always recorded against an Invoice). */
export type LeasePaymentStatus = "PAID" | "PARTIAL" | "REFUNDED";

export const LEASE_STATUS_LABELS: Record<LeaseStatus, string> = {
  PENDING: "Pending",
  ACTIVE: "Active",
  EXPIRED: "Expired",
  TERMINATED: "Terminated",
  RENEWED: "Renewed",
  CANCELLED: "Cancelled",
};

export const PAYMENT_FREQUENCY_LABELS: Record<PaymentFrequency, string> = {
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  SEMI_ANNUALLY: "Semi-annually",
  ANNUALLY: "Annually",
  CUSTOM: "Custom",
};

/** Months covered by billing frequency (null = use rent as-is). */
export function paymentFrequencyMonths(
  frequency: PaymentFrequency | string | null | undefined,
): number | null {
  switch (frequency) {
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

/** Map N months → PaymentFrequency mirror. */
export function paymentFrequencyFromMonths(months: number): PaymentFrequency {
  switch (months) {
    case 1:
      return "MONTHLY";
    case 3:
      return "QUARTERLY";
    case 6:
      return "SEMI_ANNUALLY";
    case 12:
      return "ANNUALLY";
    default:
      return "CUSTOM";
  }
}

export function resolveBillingPeriodMonths(
  billingPeriodMonths?: number | null,
  frequency?: PaymentFrequency | string | null,
): number {
  if (
    billingPeriodMonths != null &&
    Number.isFinite(billingPeriodMonths) &&
    billingPeriodMonths >= 1
  ) {
    return Math.min(120, Math.floor(billingPeriodMonths));
  }
  return paymentFrequencyMonths(frequency) ?? 1;
}

/** Period rent = monthly rent × N months. */
export function periodRentAmount(
  rentAmount: number,
  monthsOrFrequency:
    | number
    | PaymentFrequency
    | string
    | null
    | undefined,
  billingPeriodMonths?: number | null,
): number {
  let months: number | null;
  if (typeof monthsOrFrequency === "number") {
    months =
      Number.isFinite(monthsOrFrequency) && monthsOrFrequency >= 1
        ? Math.floor(monthsOrFrequency)
        : null;
  } else if (billingPeriodMonths != null) {
    months = resolveBillingPeriodMonths(billingPeriodMonths, monthsOrFrequency);
  } else {
    months = paymentFrequencyMonths(monthsOrFrequency);
  }
  const amount = months != null ? rentAmount * months : rentAmount;
  return Math.round(amount * 100) / 100;
}

/** UI presets for billing every N months. */
export const BILLING_PERIOD_PRESETS = [
  { value: 1, label: "1 month" },
  { value: 3, label: "3 months" },
  { value: 6, label: "6 months" },
  { value: 12, label: "12 months" },
] as const;

export function billingPeriodLabel(months: number): string {
  if (months === 1) return "Every 1 month";
  return `Every ${months} months`;
}

export type BillingPeriodStandard = "LEASE_MONTHS" | "CALENDAR";

export const BILLING_PERIOD_STANDARD_HINT: Record<BillingPeriodStandard, string> = {
  LEASE_MONTHS:
    "Periods follow the lease start date (e.g. every 3 months from 5 Aug → 5 Nov).",
  CALENDAR:
    "Periods follow the common calendar (e.g. quarterly Jul 1–Sep 30).",
};

/** Whole months between two ISO date strings for contract estimate. */
export function monthsBetweenDates(
  start: string,
  end?: string | null,
): number {
  if (!start || !end) return 0;
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 0;
  const months =
    (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
  return Math.max(0, months);
}

export const LEASE_TENANT_ROLE_LABELS: Record<LeaseTenantRole, string> = {
  PRIMARY: "Primary",
  CO_TENANT: "Co-tenant",
  GUARANTOR: "Guarantor",
  OCCUPANT: "Occupant",
};

export const RENT_SCHEDULE_STATUS_LABELS: Record<RentScheduleStatus, string> = {
  PENDING: "Pending",
  PAID: "Paid",
  PARTIALLY_PAID: "Partial",
  OVERDUE: "Overdue",
  WAIVED: "Waived",
};

export const LEASE_PAYMENT_STATUS_LABELS: Record<LeasePaymentStatus, string> = {
  PAID: "Paid",
  PARTIAL: "Partial",
  REFUNDED: "Refunded",
};

export const LEASE_STATUSES: LeaseStatus[] = [
  "PENDING",
  "ACTIVE",
  "EXPIRED",
  "TERMINATED",
  "RENEWED",
  "CANCELLED",
];

export const PAYMENT_FREQUENCIES: PaymentFrequency[] = [
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "SEMI_ANNUALLY",
  "ANNUALLY",
  "CUSTOM",
];

export const LEASE_TENANT_ROLES: LeaseTenantRole[] = [
  "PRIMARY",
  "CO_TENANT",
  "GUARANTOR",
  "OCCUPANT",
];

export function leaseStatusTone(status: LeaseStatus): string {
  switch (status) {
    case "ACTIVE":
      return "bg-emerald-100 text-emerald-800 ring-1 ring-inset ring-emerald-700/25";
    case "PENDING":
      return "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-400/25";
    case "EXPIRED":
      return "bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-700/25";
    case "TERMINATED":
      return "bg-rose-100 text-rose-800 ring-1 ring-inset ring-rose-700/25";
    case "RENEWED":
      return "bg-teal-100 text-teal-800 ring-1 ring-inset ring-teal-700/20";
    default:
      return "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-400/30";
  }
}

/** Very subtle row accent for lease lists (left bar + wash). */
export function leaseRowTone(
  status: LeaseStatus,
  archived?: boolean,
): string {
  if (archived) {
    return "border-l-[3px] border-l-slate-400 !bg-slate-50/70 hover:!bg-slate-100/80";
  }
  switch (status) {
    case "ACTIVE":
      return "border-l-[3px] border-l-emerald-500/80 !bg-emerald-50/25 hover:!bg-emerald-50/50";
    case "EXPIRED":
      return "border-l-[3px] border-l-amber-500/80 !bg-amber-50/30 hover:!bg-amber-50/55";
    case "TERMINATED":
      return "border-l-[3px] border-l-rose-500/75 !bg-rose-50/20 hover:!bg-rose-50/40";
    default:
      return "border-l-[3px] border-l-slate-200 hover:!bg-slate-50";
  }
}

export function scheduleStatusTone(status: RentScheduleStatus): string {
  switch (status) {
    case "PAID":
      return "bg-emerald-100 text-emerald-800 ring-emerald-200";
    case "PARTIALLY_PAID":
      return "bg-sky-100 text-sky-900 ring-sky-200";
    case "OVERDUE":
      return "bg-rose-100 text-rose-800 ring-rose-200";
    case "WAIVED":
      return "bg-zinc-100 text-zinc-700 ring-zinc-200";
    default:
      return "bg-amber-100 text-amber-900 ring-amber-200";
  }
}

export function paymentStatusTone(status: LeasePaymentStatus): string {
  switch (status) {
    case "PAID":
      return "bg-emerald-100 text-emerald-800 ring-emerald-200";
    case "PARTIAL":
      return "bg-amber-100 text-amber-900 ring-amber-200";
    case "REFUNDED":
      return "bg-slate-100 text-slate-700 ring-slate-200";
    default:
      return "bg-slate-100 text-slate-700 ring-slate-200";
  }
}

/** Company-currency amount ("KSh 12,500.00"). `currency` overrides the Company's. */
export function formatCurrency(amount: number, currency?: string | null): string {
  return formatCompanyMoney(amount, currency);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateRange(
  start: string | null | undefined,
  end: string | null | undefined,
): string {
  const a = formatDate(start);
  const b = end ? formatDate(end) : "Open-ended";
  return `${a} — ${b}`;
}

/** Primary list tabs for lease management */
export const LEASE_LIST_TABS = ["ACTIVE", "EXPIRED", "TERMINATED"] as const;
export type LeaseListTab = (typeof LEASE_LIST_TABS)[number];

export type LeaseListFilter = "ALL" | LeaseListTab;

export const LEASE_LIST_FILTER_TABS: LeaseListFilter[] = [
  "ALL",
  ...LEASE_LIST_TABS,
];

export const LEASE_LIST_TAB_LABELS: Record<LeaseListTab, string> = {
  ACTIVE: "Active",
  EXPIRED: "Expired",
  TERMINATED: "Terminated",
};

export const LEASE_LIST_FILTER_LABELS: Record<LeaseListFilter, string> = {
  ALL: "All",
  ...LEASE_LIST_TAB_LABELS,
};

export const LEASE_DOCUMENT_TYPES = [
  { value: "OTHER", label: "Lease Agreement / Other" },
  { value: "IDENTITY_CARD", label: "Identity Document" },
  { value: "INSURANCE", label: "Insurance" },
  { value: "TAX_CERTIFICATE", label: "Tax Certificate" },
  { value: "LICENSE", label: "License" },
  { value: "REGISTRATION", label: "Registration" },
] as const;

export type LeaseDocumentType = (typeof LEASE_DOCUMENT_TYPES)[number]["value"];

export interface PendingLeaseAttachment {
  id: string;
  file: File;
  name: string;
  documentType: LeaseDocumentType;
}

export function formatFileSize(bytes?: number | null): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const TERMINATION_REASONS = [
  "End of lease term",
  "Tenant request",
  "Non-payment",
  "Property sale",
  "Renovation",
  "Mutual agreement",
  "Eviction",
  "Other",
] as const;

export const DISCOUNT_TYPES = [
  { value: "NONE", label: "No Discount" },
  { value: "PERCENTAGE", label: "Percentage" },
  { value: "FIXED", label: "Fixed Amount" },
] as const;

export const REFUND_STATUSES = [
  { value: "PENDING", label: "Pending" },
  { value: "REFUNDED", label: "Refunded" },
  { value: "FORFEITED", label: "Forfeited" },
] as const;

export const LEASE_PERIOD_OPTIONS = [
  { value: 1, label: "1 Month" },
  { value: 3, label: "3 Months" },
  { value: 6, label: "6 Months" },
  { value: 12, label: "12 Months" },
  { value: 24, label: "24 Months" },
] as const;

export function calcLeaseDurationMonths(
  start: string,
  end?: string | null,
): string {
  if (!start) return "—";
  if (!end) return "Open-ended";
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return "—";
  const months =
    (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
  if (months <= 0) return "Less than 1 month";
  if (months === 1) return "1 Month";
  if (months < 12) return `${months} Months`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (rem === 0) return years === 1 ? "1 Year" : `${years} Years`;
  return `${years}y ${rem}m`;
}

export function addMonthsToDate(isoDate: string, months: number): string {
  const d = new Date(isoDate);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export interface LeaseFormDefaults {
  paymentFrequency: PaymentFrequency;
  billingPeriodMonths: number;
  leasePeriodMonths: string;
  unitId: string;
  tenantId: string;
  startDate: string;
  endDate: string;
  autoRenew: boolean;
  rentAmount: string;
  numberOfMonths: string;
  discountType: string;
  discountAmount: string;
  securityDeposit: string;
  termsAndConditions: string;
  additionalNotes: string;
  status: LeaseStatus;
}

export interface LeaseListRow {
  id: string;
  contractNumber: string | null;
  startDate: string;
  endDate: string | null;
  rentAmount: number;
  paymentFrequency: PaymentFrequency;
  billingPeriodMonths?: number | null;
  billingDay: number | null;
  securityDeposit: number | null;
  currency: string | null;
  status: LeaseStatus;
  isHistorical: boolean;
  isArchived?: boolean;
  notes: string | null;
  termsAndConditions?: string | null;
  additionalNotes?: string | null;
  autoRenew?: boolean;
  leasePeriodMonths?: number | null;
  numberOfMonths?: number | null;
  discountType?: string | null;
  discountAmount?: number | null;
  moveOutDate?: string | null;
  terminationNotes?: string | null;
  depositDeductionCleaning?: number | null;
  depositDeductionDamages?: number | null;
  depositDeductionUnpaidRent?: number | null;
  depositDeductionOther?: number | null;
  deductionNotes?: string | null;
  refundStatus?: string | null;
  refundDate?: string | null;
  refundAmount?: number | null;
  forwardingAddress?: string | null;
  forwardingPhone?: string | null;
  forwardingEmail?: string | null;
  terminatedAt?: string | null;
  terminationReason?: string | null;
  updatedAt?: string;
  unitId: string;
  unit: {
    id: string;
    unitNumber: string;
    floorNumber: number;
    building: { id: string; name: string };
  };
  tenants: Array<{
    id: string;
    role: LeaseTenantRole;
    tenant: {
      id: string;
      displayName: string | null;
      contactEmail: string | null;
      contactPhone: string | null;
      user: { id: string; name: string; email: string } | null;
    };
  }>;
}

export interface LeaseDetailResponse {
  lease: LeaseDetailLease;
  scheduleSummary: Record<string, number>;
  outstandingBalance: number;
  rentOutstanding?: number;
  depositOutstanding?: number;
  recentPayments: LeasePaymentRow[];
  documents: DocumentRow[];
}

export interface LeaseDetailLease {
  id: string;
  contractNumber: string | null;
  startDate: string;
  endDate: string | null;
  rentAmount: number;
  paymentFrequency: PaymentFrequency;
  billingPeriodMonths?: number | null;
  billingDay: number | null;
  securityDeposit: number | null;
  currency: string | null;
  status: LeaseStatus;
  occupantType?: "TENANT" | "OWNER";
  isHistorical: boolean;
  isArchived?: boolean;
  notes: string | null;
  termsAndConditions?: string | null;
  additionalNotes?: string | null;
  autoRenew?: boolean;
  leasePeriodMonths?: number | null;
  numberOfMonths?: number | null;
  discountType?: string | null;
  discountAmount?: number | null;
  moveOutDate?: string | null;
  terminationNotes?: string | null;
  depositDeductionCleaning?: number | null;
  depositDeductionDamages?: number | null;
  depositDeductionUnpaidRent?: number | null;
  depositDeductionOther?: number | null;
  deductionNotes?: string | null;
  refundStatus?: string | null;
  refundDate?: string | null;
  refundAmount?: number | null;
  forwardingAddress?: string | null;
  forwardingPhone?: string | null;
  forwardingEmail?: string | null;
  terminationReason: string | null;
  terminatedAt: string | null;
  unitId: string;
  unit: {
    id: string;
    unitNumber: string;
    floorNumber: number;
    status: string;
    building: { id: string; name: string };
  };
  tenants: LeaseTenantRow[];
}

export function leaseDetailToFormDefaults(lease: LeaseDetailLease): LeaseFormDefaults {
  const primary =
    lease.tenants.find((t) => t.role === "PRIMARY") ?? lease.tenants[0];
  return {
    paymentFrequency: lease.paymentFrequency,
    billingPeriodMonths: resolveBillingPeriodMonths(
      lease.billingPeriodMonths,
      lease.paymentFrequency,
    ),
    leasePeriodMonths: String(
      lease.leasePeriodMonths ?? lease.numberOfMonths ?? 12,
    ),
    unitId: lease.unitId,
    tenantId: primary?.tenant.id ?? "",
    startDate: toDateInputValue(lease.startDate),
    endDate: toDateInputValue(lease.endDate),
    autoRenew: lease.autoRenew ?? false,
    rentAmount: String(lease.rentAmount),
    numberOfMonths: String(lease.numberOfMonths ?? 1),
    discountType: lease.discountType?.trim() || "NONE",
    discountAmount:
      lease.discountAmount != null ? String(lease.discountAmount) : "",
    securityDeposit: String(lease.securityDeposit ?? 0),
    termsAndConditions: lease.termsAndConditions ?? "",
    additionalNotes: lease.additionalNotes ?? lease.notes ?? "",
    status: lease.status,
  };
}

export interface LeaseTenantRow {
  id: string;
  role: LeaseTenantRole;
  startDate: string | null;
  endDate: string | null;
  isActive: boolean;
  tenant: {
    id: string;
    displayName: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    user: {
      id: string;
      name: string;
      email: string;
      phone: string | null;
    } | null;
  };
}

export interface RentScheduleRow {
  id: string;
  periodStartDate: string;
  periodEndDate: string;
  dueDate: string;
  expectedAmount: number;
  paidAmount: number;
  status: RentScheduleStatus;
  notes: string | null;
  /** The Invoice covering this period, or null when not yet invoiced. */
  invoice?: {
    id: string;
    invoiceNumber: string;
    status: string;
    balance: number;
  } | null;
}

/** A Payment on this lease (recorded against an Invoice; its printed proof is the Receipt). */
export interface LeasePaymentRow {
  id: string;
  amount: number;
  paidAt: string;
  receiptNumber: string | null;
  status: LeasePaymentStatus;
  paymentMethod: { id: string; name: string } | null;
  invoice: { id: string; invoiceNumber: string } | null;
  leaseId?: string | null;
}

export interface DocumentRow {
  id: string;
  name: string;
  type: string;
  url: string;
  uploadedAt: string;
  status: string;
  fileSize?: number | null;
  fileType?: string | null;
}

/**
 * Where "Record payment" goes for a lease: the Financial record-payment flow for
 * the oldest open Invoice covering one of its schedule periods, otherwise the
 * unpaid Invoices list. Payments are only ever recorded against an Invoice.
 */
export function leaseRecordPaymentHref(
  schedules: Pick<RentScheduleRow, "dueDate" | "invoice">[],
): string {
  const open = schedules
    .filter(
      (s) =>
        s.invoice &&
        s.invoice.balance > 0 &&
        s.invoice.status !== "PAID" &&
        s.invoice.status !== "CANCELLED",
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  return open?.invoice
    ? `/dashboard/admin/financial/payments/record?invoiceId=${open.invoice.id}`
    : "/dashboard/admin/financial/invoices?status=UNPAID";
}
