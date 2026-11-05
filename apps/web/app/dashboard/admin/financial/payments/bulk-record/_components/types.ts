import type { InvoiceRow } from "../../../_components/types";
import {
  defaultSplitDraft,
  type ChargeSplitDraft,
} from "../../../_components/payment-allocation";

export const OPEN_INVOICE_STATUSES = [
  "PENDING",
  "PARTIALLY_PAID",
  "OVERDUE",
] as const;

export type OpenInvoiceStatus = (typeof OPEN_INVOICE_STATUSES)[number];

export type BulkPaymentRowDraft = {
  amount: string;
  /** Per-charge share of amount (strings for controlled inputs). */
  split: ChargeSplitDraft;
  paymentMethodId: string;
  accountId: string;
  /** YYYY-MM-DD paid date */
  paidAt: string;
  /** YYYY-MM attribution month */
  paymentMonth: string;
  discountType: "NONE" | "FIXED" | "PERCENTAGE";
  discountValue: string;
  notes: string;
};

export type BulkPaymentHeaderDefaults = {
  paymentMethodId: string;
  accountId: string;
  paidAt: string;
  /** Optional default attribution month (YYYY-MM) */
  paymentMonth?: string;
};

export type BulkRecordResult = {
  createdCount: number;
  failedCount: number;
  successes: Array<{
    index: number;
    invoiceId: string;
    paymentId: string;
    receiptNumber: string;
    amount: number;
  }>;
  failures: Array<{
    index: number;
    invoiceId: string;
    error: string;
  }>;
};

export function isOpenInvoice(invoice: InvoiceRow): boolean {
  return (OPEN_INVOICE_STATUSES as readonly string[]).includes(invoice.status);
}

/** Local calendar date as YYYY-MM-DD */
export function nowLocalDate(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

export function paymentMonthFromInvoice(invoice: InvoiceRow): string {
  return new Date(invoice.periodStartDate).toISOString().slice(0, 7);
}

export function paymentPeriodFromInvoice(invoice: InvoiceRow): string {
  return `${new Date(invoice.periodStartDate).toLocaleDateString()} – ${new Date(invoice.periodEndDate).toLocaleDateString()}`;
}

export function defaultDraftForInvoice(
  invoice: InvoiceRow,
  header?: Partial<BulkPaymentHeaderDefaults>,
  amountOverride?: number,
): BulkPaymentRowDraft {
  const amount =
    amountOverride != null && Number.isFinite(amountOverride) && amountOverride > 0
      ? amountOverride
      : invoice.balance;
  return {
    amount: String(amount),
    split: defaultSplitDraft(invoice, amount),
    paymentMethodId: header?.paymentMethodId ?? "",
    accountId: header?.accountId ?? "",
    paidAt: header?.paidAt ?? nowLocalDate(),
    paymentMonth: header?.paymentMonth || paymentMonthFromInvoice(invoice),
    discountType: "NONE",
    discountValue: "",
    notes: "",
  };
}
