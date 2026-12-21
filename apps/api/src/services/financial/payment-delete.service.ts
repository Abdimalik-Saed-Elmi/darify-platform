import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { syncRentScheduleFromInvoice } from "@/services/financial/invoice.service";
import { cancelPaymentInBooks } from "@/services/financial/rent-postings.service";
import logger from "@/utils/logger";

/**
 * Settled as taken by an administrator's hand (round 2), and never confirmed by WaafiPay's signed message: the stored
 * answer carries the settlement and no message of WaafiPay's.
 */
export function settledTakenByHandOnly(raw: unknown): boolean {
  const r = (raw && typeof raw === "object" ? raw : {}) as { settled?: { outcome?: string }; webhook?: unknown; gatewayConfirmed?: unknown };
  return r.settled?.outcome === "TAKEN" && r.webhook === undefined && r.gatewayConfirmed === undefined;
}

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
  /**
   * Round 4: who asks. A payment settled with WaafiPay "taken" by an administrator's hand is cancelled only by an
   * administrator (true); a manager (false) is refused 403. Left out, it is refused as any WaafiPay payment is.
   */
  byAdministrator?: boolean;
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
  // Round 3: a payment an administrator settled as taken by hand, that WaafiPay has not confirmed, may be cancelled with
  // a reason (the settlement may have been wrong). Only a gateway-confirmed payment must be refunded instead.
  const handSettled =
    payment.gatewayReference && payment.status !== "REFUNDED"
      ? await prisma.waafiPayTransaction.findFirst({
          where: { referenceId: payment.gatewayReference, companyId, financialPaymentId: payment.id },
          select: { id: true, rawResponse: true, updatedAt: true },
        })
      : null;
  const settledByHandOnly = !!handSettled && settledTakenByHandOnly(handSettled.rawResponse);
  if (settledByHandOnly && options.byAdministrator === false) {
    throw new PaymentDeleteError(
      "Only an administrator can cancel a payment settled with WaafiPay by hand",
      403,
      "ADMINISTRATOR_ONLY",
    );
  }
  if (payment.gatewayReference && payment.status !== "REFUNDED" && !(settledByHandOnly && options.byAdministrator)) {
    throw new PaymentDeleteError(
      "WaafiPay gateway payments cannot be cancelled. Use Refund WaafiPay instead so the gateway and ledger stay in sync.",
      409,
      "GATEWAY_PAYMENT_USE_REFUND",
    );
  }

  const suffix = options.ledgerDescriptionSuffix ? ` ${options.ledgerDescriptionSuffix}` : "";
  const { invoice } = await withCashAndBankTransaction(async (tx) => {
    const cancelled = await cancelPaymentInBooks(tx, {
      companyId,
      payment,
      reason: options.reason,
      cancelledById: options.cancelledById,
      listed: options.listed,
      skipInvoiceRecompute: options.skipInvoiceRecompute,
      cashDescription: `Payment cancelled ${payment.receiptNumber}${suffix}`,
    });
    if (handSettled && settledByHandOnly && options.byAdministrator) {
      // The attempt is open to WaafiPay's own word again: its signed approval, if it ever comes, records the money once
      // (the reference is taken off the cancelled Payment so that it can).
      await tx.financialPayment.update({ where: { id: payment.id }, data: { gatewayReference: null } });
      const moved = await tx.waafiPayTransaction.updateMany({
        // Round 4: on the row as it was read. WaafiPay's signed confirmation saved in between moves updatedAt, so the
        // cancel fails (and this transaction, with its reversal, is not kept).
        where: { id: handSettled.id, financialPaymentId: payment.id, status: "COMPLETED", updatedAt: handSettled.updatedAt },
        data: {
          status: "FAILED",
          financialPaymentId: null,
          responseMsg: `Settled as taken by hand, then cancelled: ${options.reason}`,
          rawResponse: { settlementCancelled: { reason: options.reason, byUserId: options.cancelledById ?? null, at: new Date().toISOString() }, before: handSettled.rawResponse } as Prisma.InputJsonObject,
        },
      });
      if (moved.count === 0) throw new PaymentDeleteError("WaafiPay's answer for this payment arrived a moment ago. Look at it again.", 409, "GATEWAY_PAYMENT_USE_REFUND");
    }
    return cancelled;
  });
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
