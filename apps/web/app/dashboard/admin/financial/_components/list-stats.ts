import type { InvoiceRow, FinancialPaymentRow } from "./types";
import {
  CHARGE_TYPES,
  emptyCharges,
  invoiceChargeAmounts,
  invoiceCollectedCharges,
  paymentChargeSplit,
  remainingCharges,
  round2,
  sumCharges,
  totalOfCharges,
  type ChargeAmounts,
} from "@/lib/charges";

export type InvoiceListStats = {
  total: number;
  /** PENDING + OVERDUE */
  unpaid: number;
  /** Subset of unpaid — for indicator only, not a separate status card. */
  overdue: number;
  paid: number;
  partiallyPaid: number;
  outstanding: number;
  /** Billed / collected / outstanding per charge (rent means rent only). */
  billedByCharge: ChargeAmounts;
  paidByCharge: ChargeAmounts;
  outstandingByCharge: ChargeAmounts;
  rentBilled: number;
  rentPaid: number;
  rentOutstanding: number;
  depositBilled: number;
  depositPaid: number;
  depositOutstanding: number;
  totalBilled: number;
  totalPaid: number;
  totalOutstanding: number;
};

/**
 * KPIs for the currently visible (filtered) invoice rows.
 *
 * Billed per charge uses the invoice `charges`; collected per charge uses the
 * list API `collected` (payment splits), matching rent-collection KPIs.
 */
export function summarizeInvoiceRows(rows: InvoiceRow[]): InvoiceListStats {
  const stats: InvoiceListStats = {
    total: rows.length,
    unpaid: 0,
    overdue: 0,
    paid: 0,
    partiallyPaid: 0,
    outstanding: 0,
    billedByCharge: emptyCharges(),
    paidByCharge: emptyCharges(),
    outstandingByCharge: emptyCharges(),
    rentBilled: 0,
    rentPaid: 0,
    rentOutstanding: 0,
    depositBilled: 0,
    depositPaid: 0,
    depositOutstanding: 0,
    totalBilled: 0,
    totalPaid: 0,
    totalOutstanding: 0,
  };

  for (const row of rows) {
    if (row.status === "PENDING" || row.status === "OVERDUE") {
      stats.unpaid += 1;
      if (row.status === "OVERDUE") stats.overdue += 1;
    } else if (row.status === "PAID") {
      stats.paid += 1;
    } else if (row.status === "PARTIALLY_PAID") {
      stats.partiallyPaid += 1;
    }

    if (row.status !== "CANCELLED") {
      const charges = invoiceChargeAmounts(row);
      const collected = invoiceCollectedCharges(row);
      stats.billedByCharge = sumCharges(stats.billedByCharge, charges);
      stats.paidByCharge = sumCharges(stats.paidByCharge, collected);
      stats.outstandingByCharge = sumCharges(
        stats.outstandingByCharge,
        remainingCharges(charges, collected),
      );
      stats.totalPaid = round2(stats.totalPaid + (row.paidAmount ?? 0));
      stats.totalOutstanding = round2(stats.totalOutstanding + (row.balance ?? 0));
      stats.outstanding = round2(stats.outstanding + (row.balance ?? 0));
    }
  }

  stats.rentBilled = stats.billedByCharge.RENT;
  stats.rentPaid = stats.paidByCharge.RENT;
  stats.rentOutstanding = stats.outstandingByCharge.RENT;
  stats.depositBilled = stats.billedByCharge.SECURITY_DEPOSIT;
  stats.depositPaid = stats.paidByCharge.SECURITY_DEPOSIT;
  stats.depositOutstanding = stats.outstandingByCharge.SECURITY_DEPOSIT;
  stats.totalBilled = totalOfCharges(stats.billedByCharge);

  return stats;
}

export type PaymentListStats = {
  count: number;
  totalCollected: number;
  /** Collected per charge (rent means rent only). */
  collectedByCharge: ChargeAmounts;
  rentCollected: number;
  depositCollected: number;
  refundedCount: number;
};

/** Prefer the server per-charge split (`chargeAllocations`), else stored fields. */
export function summarizePaymentRows(
  rows: FinancialPaymentRow[],
): PaymentListStats {
  const stats: PaymentListStats = {
    count: 0,
    totalCollected: 0,
    collectedByCharge: emptyCharges(),
    rentCollected: 0,
    depositCollected: 0,
    refundedCount: 0,
  };

  for (const row of rows) {
    if (row.status === "REFUNDED") {
      stats.refundedCount += 1;
      continue;
    }
    stats.count += 1;
    stats.totalCollected = round2(stats.totalCollected + (row.amount ?? 0));
    stats.collectedByCharge = sumCharges(stats.collectedByCharge, paymentChargeSplit(row));
  }

  for (const t of CHARGE_TYPES) stats.collectedByCharge[t] = round2(stats.collectedByCharge[t]);
  stats.rentCollected = stats.collectedByCharge.RENT;
  stats.depositCollected = stats.collectedByCharge.SECURITY_DEPOSIT;
  return stats;
}
