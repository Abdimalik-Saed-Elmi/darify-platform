import prisma from "@/lib/prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { syncRentScheduleFromInvoice } from "@/services/financial/invoice.service";
import { cancelPaymentInBooks } from "@/services/financial/rent-postings.service";
import logger from "@/utils/logger";

export class PaymentDeleteError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "PaymentDeleteError";
  }
}

export type CancelledPaymentResult = {
  id: string;
  receiptNumber: string;
  amount: number;
  accountId: string;
  invoiceId: string | null;
  status: string;
  gatewayReference: string | null;
  invoiceStatus: string | null;
  invoiceBalance: number | null;
  invoicePaidAmount: number | null;
  /** Building id for manager-scope checks (from linked unit). */
  buildingId: string | null;
};

/** @deprecated name kept for older imports. */
export type DeletedPaymentResult = CancelledPaymentResult;

export type CancelPaymentRecordOptions = {
  /** Why it is cancelled (required; shown on the cancelled Payment and its Reversal). */
  reason: string;
  cancelledById?: string | null;
  /**
   * false: hide it instead of listing it as Cancelled (an Invoice deleted before
   * the books started takes its Payments with it).
   */
  listed?: boolean;
  /** Skip the Invoice recompute (the Invoice is being deleted). */
  skipInvoiceRecompute?: boolean;
  /** Suffix on the Cash & Bank line (e.g. the invoice number when cascading). */
  ledgerDescriptionSuffix?: string;
};

/**
 * Cancel a Payment by a Reversal (it is never erased): in one transaction it is
 * marked Cancelled with the reason, its money leaves the Cash & Bank Account,
 * its rent share leaves the Owner Ledger, its Journal Entry is reversed and its
 * Invoice is refreshed. Refuses a non-refunded WaafiPay payment (refund it).
 */
export async function cancelPaymentRecord(
  companyId: string,
  paymentId: string,
  options: CancelPaymentRecordOptions,
): Promise<CancelledPaymentResult> {
  const payment = await prisma.financialPayment.findFirst({
    where: { id: paymentId, companyId, isDeleted: false },
    include: { unit: { select: { buildingId: true } } },
  });
  if (!payment) throw new PaymentDeleteError("Payment not found", 404);
  if (!options.reason?.trim()) {
    throw new PaymentDeleteError("Give a reason for cancelling this payment", 400, "REASON_REQUIRED");
  }
  if (payment.gatewayReference && payment.status !== "REFUNDED") {
    throw new PaymentDeleteError(
      "WaafiPay gateway payments cannot be cancelled. Use Refund WaafiPay instead so the gateway and ledger stay in sync.",
      409,
      "GATEWAY_PAYMENT_USE_REFUND",
    );
  }

  const suffix = options.ledgerDescriptionSuffix ? ` ${options.ledgerDescriptionSuffix}` : "";
  const { invoice } = await withCashAndBankTransaction((tx) =>
    cancelPaymentInBooks(tx, {
      companyId,
      payment,
      reason: options.reason,
      cancelledById: options.cancelledById,
      listed: options.listed,
      skipInvoiceRecompute: options.skipInvoiceRecompute,
      cashDescription: `Payment cancelled ${payment.receiptNumber}${suffix}`,
    }),
  );
  if (invoice) {
    try {
      await syncRentScheduleFromInvoice(invoice);
    } catch (err) {
      logger.error("Rent Schedule refresh failed (payment cancelled):", err);
    }
  }

  return {
    id: payment.id,
    receiptNumber: payment.receiptNumber,
    amount: payment.amount,
    accountId: payment.accountId,
    invoiceId: payment.invoiceId,
    status: payment.status,
    gatewayReference: payment.gatewayReference,
    invoiceStatus: invoice?.status ?? null,
    invoiceBalance: invoice?.balance ?? null,
    invoicePaidAmount: invoice?.paidAmount ?? null,
    buildingId: payment.unit?.buildingId ?? null,
  };
}
