/**
 * Owner Invoices and Owner Invoice Payments (CONTEXT.md "Owner Invoice",
 * ADR 0004) — types, API paths and query keys shared by the Financial →
 * Owner Invoices screens, the Owner profile tabs, the Owner portal and PDFs.
 *
 * Admin screens call `/api/v1/admin/financial/...`; apiFetch rewrites that to
 * `/api/v1/manager/...` on building-manager pages. The Owner portal uses
 * `/api/v1/property-owner/...`.
 */

import { formatMoney } from "./money";

export type OwnerInvoiceStatus =
  | "PENDING"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERDUE"
  | "CANCELLED";

export type ServiceChargeRateSource = "OVERRIDE" | "UNIT_TYPE" | "NONE" | "MANUAL";

export type OwnerRef = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

/** List row (GET /financial/owner-invoices). Dates are ISO strings (UTC midnight). */
export type OwnerInvoiceRow = {
  id: string;
  invoiceNumber: string;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  invoiceDate: string;
  dueDate: string;
  /** For a manager: the units, and what they bill, in his own buildings. */
  unitCount: number;
  totalAmount: number;
  /** null for a manager when the invoice also has units outside his buildings: it is then not his to split. */
  paidAmount: number | null;
  balance: number | null;
  status: OwnerInvoiceStatus;
  notes: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
  owner: OwnerRef;
  /** Past due with money owed (also true for PARTIALLY_PAID). */
  isOverdue: boolean;
};

export type OwnerInvoiceLine = {
  id: string;
  unitId: string;
  buildingId: string;
  unitLabel: string;
  buildingName: string;
  unitTypeId: string | null;
  unitTypeName: string;
  rate: number;
  rateSource: ServiceChargeRateSource;
  periodStart: string;
  periodEnd: string;
  amount: number;
};

/** Page-1 summary row: lines grouped by Unit Type + rate (server-computed). */
export type OwnerInvoiceSummaryRow = {
  description: string;
  unitTypeName: string;
  rate: number;
  units: number;
  amount: number;
};

export type OwnerInvoicePaymentSource = "OWNER_BALANCE" | "ACCOUNT";

export type OwnerInvoicePayment = {
  id: string;
  amount: number;
  source: OwnerInvoicePaymentSource;
  reference: string | null;
  notes: string | null;
  paidAt: string;
  receiptNumber: string;
  /** Owner Invoice balance left after this payment. */
  invoiceBalanceAfter: number;
  /** Owner Ledger balance after this payment (OWNER_BALANCE only). null for a manager when the owner has units outside his buildings. */
  ownerBalanceAfter: number | null;
  isCancelled: boolean;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  ownerId: string;
  ownerInvoiceId: string;
  account: { id: string; name: string; type: string } | null;
  paymentMethod: { id: string; name: string } | null;
  recordedBy: { id: string; name: string } | null;
  owner: OwnerRef;
  ownerInvoice: {
    id: string;
    invoiceNumber: string;
    periodStart: string;
    periodEnd: string;
    totalAmount: number;
    balance: number;
    status: OwnerInvoiceStatus;
  };
};

/** GET /financial/owner-invoices/:id (and the owner-portal equivalent). */
export type OwnerInvoiceDetail = OwnerInvoiceRow & {
  cancelledById: string | null;
  lines: OwnerInvoiceLine[];
  payments: OwnerInvoicePayment[];
  summary: {
    rows: OwnerInvoiceSummaryRow[];
    totalUnits: number;
    totalAmount: number;
  };
  /** Owner Ledger balance now. null as `balance` is, and for a manager when the owner has units outside his buildings. */
  ownerBalance: number | null;
  /** Most that "From owner balance" can take now (min of balance and amount owed). null as `ownerBalance` is. */
  maxFromBalance: number | null;
};

export type OwnerInvoiceKpis = {
  count: number;
  billed: number;
  collected: number | null;
  outstanding: number | null;
  overdueCount: number;
  overdueAmount: number | null;
};

export type OwnerInvoicePeriod = {
  key: string;
  start: string;
  end: string;
  defaultDueDate: string;
};

/** GET /financial/owner-invoices/draft?ownerId&month */
export type OwnerInvoiceDraft = {
  owner: OwnerRef;
  /** null for a manager when the owner has units outside his buildings. */
  ownerBalance: number | null;
  period: OwnerInvoicePeriod;
  lines: Array<{
    unitId: string;
    unitLabel: string;
    buildingId: string;
    buildingName: string;
    unitTypeId: string | null;
    unitTypeName: string;
    /** null = "No rate — enter manually". */
    rate: number | null;
    rateSource: ServiceChargeRateSource;
  }>;
  unitsWithoutRate: number;
  existingInvoice: { id: string; invoiceNumber: string; status: OwnerInvoiceStatus } | null;
};

export type GeneratePreviewStatus =
  | "READY"
  | "ALREADY_INVOICED"
  | "MISSING_RATES"
  | "OUT_OF_SCOPE";

/** GET /financial/owner-invoices/generate/preview?month */
export type OwnerInvoiceGeneratePreview = {
  period: OwnerInvoicePeriod;
  rows: Array<{
    owner: OwnerRef;
    unitCount: number;
    unitsWithoutRate: number;
    totalAmount: number;
    status: GeneratePreviewStatus;
    existingInvoice: { id: string; invoiceNumber: string } | null;
  }>;
  totals: { owners: number; ready: number; units: number; amount: number };
};

/** POST /financial/owner-invoices/generate */
export type OwnerInvoiceGenerateResult = {
  period: OwnerInvoicePeriod;
  created: Array<{ id: string; invoiceNumber: string; ownerName: string; totalAmount: number }>;
  skipped: Array<{ ownerId: string; ownerName: string; reason: string }>;
};

/** GET .../message-context (invoice or receipt). */
export type OwnerMessageContext = {
  kind: "invoice" | "receipt";
  documentNumber: string;
  owner: { id: string; name: string; phone: string | null; email: string | null };
  companyName: string;
  currency: string;
  mergeVars: Record<string, string>;
  channels: {
    sms: { configured: boolean; hasPhone: boolean };
    whatsapp: { configured: boolean; hasPhone: boolean };
    email: { configured: boolean; hasEmail: boolean };
  };
  templates: { sms: string; whatsapp: string; emailSubject: string; emailBody: string };
  preview: { sms: string; whatsapp: string; emailSubject: string; emailBody: string };
  status: string;
};

// ------------------------------------------------------------------ paths

export const OWNER_INVOICE_API = {
  list: "/api/v1/admin/financial/owner-invoices",
  kpis: "/api/v1/admin/financial/owner-invoices/kpis",
  draft: "/api/v1/admin/financial/owner-invoices/draft",
  generatePreview: "/api/v1/admin/financial/owner-invoices/generate/preview",
  generate: "/api/v1/admin/financial/owner-invoices/generate",
  detail: (id: string) => `/api/v1/admin/financial/owner-invoices/${id}`,
  cancel: (id: string) => `/api/v1/admin/financial/owner-invoices/${id}/cancel`,
  recordPayment: (id: string) => `/api/v1/admin/financial/owner-invoices/${id}/payments`,
  messageContext: (id: string) =>
    `/api/v1/admin/financial/owner-invoices/${id}/message-context`,
  send: (id: string) => `/api/v1/admin/financial/owner-invoices/${id}/send`,
  payments: "/api/v1/admin/financial/owner-invoice-payments",
  payment: (id: string) => `/api/v1/admin/financial/owner-invoice-payments/${id}`,
  cancelPayment: (id: string) =>
    `/api/v1/admin/financial/owner-invoice-payments/${id}/cancel`,
  receiptContext: (id: string) =>
    `/api/v1/admin/financial/owner-invoice-payments/${id}/message-context`,
  sendReceipt: (id: string) =>
    `/api/v1/admin/financial/owner-invoice-payments/${id}/send`,
} as const;

export const OWNER_PORTAL_API = {
  invoices: "/api/v1/property-owner/owner-invoices",
  invoice: (id: string) => `/api/v1/property-owner/owner-invoices/${id}`,
  payments: "/api/v1/property-owner/owner-invoice-payments",
  payment: (id: string) => `/api/v1/property-owner/owner-invoice-payments/${id}`,
  pdfContext: "/api/v1/property-owner/pdf-context",
} as const;

/**
 * Query keys. Everything starts with "owner-invoices" so one invalidation
 * refreshes lists, details and payments; the Owner profile uses
 * ["owner-ledger", ownerId, ...] and is invalidated alongside.
 */
export const ownerInvoiceKeys = {
  all: ["owner-invoices"] as const,
  list: (params: Record<string, unknown>) => ["owner-invoices", "list", params] as const,
  kpis: (params: Record<string, unknown>) => ["owner-invoices", "kpis", params] as const,
  detail: (id: string) => ["owner-invoices", "detail", id] as const,
  payments: (params: Record<string, unknown>) => ["owner-invoices", "payments", params] as const,
  payment: (id: string) => ["owner-invoices", "payment", id] as const,
  draft: (ownerId: string, month: string) => ["owner-invoices", "draft", ownerId, month] as const,
  preview: (month: string) => ["owner-invoices", "generate-preview", month] as const,
};

// ------------------------------------------------------------------ formatting

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));

/** Owner Invoice dates are calendar days stored at UTC midnight: read the ISO day. */
function isoDay(value: string | Date | null | undefined): [number, number, number] | null {
  if (!value) return null;
  const s = typeof value === "string" ? value : value.toISOString();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** "01 Oct 2026" */
export function formatOwnerInvoiceDate(value: string | Date | null | undefined): string {
  const d = isoDay(value);
  if (!d) return "—";
  return `${String(d[2]).padStart(2, "0")} ${MONTHS_SHORT[d[1] - 1]} ${d[0]}`;
}

/** "October 2026" from "2026-10" or a period start. */
export function formatPeriodMonth(value: string | Date | null | undefined): string {
  if (typeof value === "string" && /^\d{4}-\d{2}$/.test(value)) {
    const [y, m] = value.split("-").map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  }
  const d = isoDay(value);
  return d ? `${MONTHS[d[1] - 1]} ${d[0]}` : "—";
}

/** "01 Oct 2026 – 31 Oct 2026" */
export function formatOwnerInvoicePeriod(start: string, end: string): string {
  return `${formatOwnerInvoiceDate(start)} – ${formatOwnerInvoiceDate(end)}`;
}

/** "YYYY-MM" for the current (local) month, or offset by `delta` months. */
export function monthKey(delta = 0, from: Date = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth() + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** "yyyy-MM-dd" of an ISO date (UTC day). */
export function toDayInput(value: string | null | undefined): string {
  const d = isoDay(value);
  return d
    ? `${d[0]}-${String(d[1]).padStart(2, "0")}-${String(d[2]).padStart(2, "0")}`
    : "";
}

/** True when a manager is shown only his own buildings' part of the invoice. */
export function isPartOfOwnerInvoice(row: Pick<OwnerInvoiceRow, "balance">): boolean {
  return row.balance == null;
}

/** An amount, or a dash for one that is not given. */
export function ownerInvoiceMoney(amount: number | null): string {
  return amount == null ? "—" : formatMoney(amount);
}

export function unitCountLabel(n: number): string {
  return `${n} unit${n === 1 ? "" : "s"}`;
}

export const OWNER_INVOICE_STATUS_LABELS: Record<OwnerInvoiceStatus, string> = {
  PENDING: "Pending",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
  OVERDUE: "Overdue",
  CANCELLED: "Cancelled",
};

export const OWNER_INVOICE_STATUS_TONES: Record<OwnerInvoiceStatus, string> = {
  PENDING: "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15",
  PARTIALLY_PAID: "bg-sky-100 text-sky-800 ring-1 ring-sky-600/15",
  PAID: "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15",
  OVERDUE: "bg-red-100 text-red-700 ring-1 ring-red-600/15",
  CANCELLED: "bg-slate-100 text-slate-500 ring-1 ring-slate-400/15",
};

/** "Paid from balance" or "EVC Plus · Salaam Bank". */
export function paymentSourceLabel(p: Pick<OwnerInvoicePayment, "source" | "paymentMethod" | "account">): string {
  if (p.source === "OWNER_BALANCE") return "Paid from balance";
  return [p.paymentMethod?.name, p.account?.name].filter(Boolean).join(" · ") || "Cash / bank";
}

export const RATE_SOURCE_LABELS: Record<ServiceChargeRateSource, string> = {
  OVERRIDE: "Unit override",
  UNIT_TYPE: "Unit type rate",
  NONE: "No rate",
  MANUAL: "Entered manually",
};

/**
 * Lines grouped by Unit Type + rate (same rule as the server's PDF summary),
 * for live previews before an Owner Invoice is saved.
 */
export function summarizeOwnerInvoiceLines(
  lines: Array<{ unitTypeName: string; rate: number }>,
): { rows: OwnerInvoiceSummaryRow[]; totalUnits: number; totalAmount: number } {
  const groups = new Map<string, OwnerInvoiceSummaryRow>();
  for (const line of lines) {
    const typeName = line.unitTypeName?.trim() || "No unit type";
    const rate = Math.round(line.rate * 100) / 100;
    const key = `${typeName}\u0000${rate}`;
    const row =
      groups.get(key) ??
      { description: `Owner Service Charge — ${typeName}`, unitTypeName: typeName, rate, units: 0, amount: 0 };
    row.units += 1;
    row.amount = Math.round((row.amount + rate) * 100) / 100;
    groups.set(key, row);
  }
  const rows = [...groups.values()].sort(
    (a, b) =>
      a.unitTypeName.localeCompare(b.unitTypeName, undefined, { numeric: true }) || a.rate - b.rate,
  );
  return {
    rows,
    totalUnits: lines.length,
    totalAmount: Math.round(lines.reduce((s, l) => s + l.rate, 0) * 100) / 100,
  };
}
