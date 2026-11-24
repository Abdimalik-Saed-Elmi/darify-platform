import { endOfMonth, startOfDay, startOfMonth } from "date-fns";
import { businessCalendarMonthKey } from "@/utils/business-timezone";
import { invoiceChargeAmounts, type InvoiceChargeFields } from "./charges";

/** Match lease + billing month (handles off-by-one period end dates), in the Company's zone. */
export function billingMonthKey(leaseId: string, periodStart: Date, timeZone: string): string {
  return `${leaseId}|${businessCalendarMonthKey(periodStart, timeZone)}`;
}

export function billingMonthBounds(periodStart: Date): { gte: Date; lte: Date } {
  const start = startOfMonth(startOfDay(periodStart));
  return { gte: start, lte: endOfMonth(start) };
}

type InvoiceAmountFields = InvoiceChargeFields;

type InvoicePaymentFields = InvoiceAmountFields & {
  paidAmount: number;
  status: string;
};

/** Rent portion of an invoice (excludes security deposit and Utility Charges). */
export function invoiceRentPortion(invoice: InvoiceAmountFields): number {
  return invoiceChargeAmounts(invoice).RENT;
}

/** Rent collected via this invoice. */
export function invoiceRentPaid(invoice: InvoicePaymentFields): number {
  const rentPortion = invoiceRentPortion(invoice);
  if (invoice.status === "PAID") return rentPortion;
  return Math.min(invoice.paidAmount, rentPortion);
}

/** Unpaid rent still owed on this invoice. */
export function invoiceRentOutstanding(invoice: InvoicePaymentFields): number {
  return Math.max(0, invoiceRentPortion(invoice) - invoiceRentPaid(invoice));
}

/** Security deposit portion of an invoice. */
export function invoiceDepositPortion(invoice: InvoiceAmountFields): number {
  return invoiceChargeAmounts(invoice).SECURITY_DEPOSIT;
}

/** Security deposit collected via this invoice (rent-first allocation). */
export function invoiceDepositPaid(invoice: InvoicePaymentFields): number {
  const depositPortion = invoiceDepositPortion(invoice);
  if (depositPortion <= 0) return 0;
  if (invoice.status === "PAID") return depositPortion;
  const rentPortion = invoiceRentPortion(invoice);
  return Math.min(
    Math.max(0, invoice.paidAmount - rentPortion),
    depositPortion,
  );
}

/** Unpaid security deposit still owed on this invoice. */
export function invoiceDepositOutstanding(invoice: InvoicePaymentFields): number {
  return Math.max(0, invoiceDepositPortion(invoice) - invoiceDepositPaid(invoice));
}
