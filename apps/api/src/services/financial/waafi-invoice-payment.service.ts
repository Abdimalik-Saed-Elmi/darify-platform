import {
  FinancialPaymentStatus,
  WaafiPayTransactionStatus,
  type Prisma,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import Logger from "@/utils/logger";
import { generateReceiptNumber } from "@/services/financial/account-ledger.service";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import {
  CASH_AND_BANK_REFERENCE,
  planPaymentEntries,
} from "@/services/financial/cash-and-bank-rules";
import {
  afterPaymentCommitted,
  resolveNewPaymentAllocation,
} from "@/services/financial/payment-allocation.service";
import { chargesToPaymentFields } from "@/services/financial/charges";
import {
  recordPaymentInBooks,
  refundPaymentInBooks,
} from "@/services/books/rent-postings.service";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import { calendarMonthKey } from "@/services/report/billing-month-attribution";
import {
  extractWaafiPaymentState,
  extractWaafiTransactionId,
  getCompanyWaafiPayCredentials,
  getErrorMessage,
  getUserFriendlyWaafiMessage,
  normalizeWaafiPhoneNumber,
  initiatePurchase,
  isPaymentSuccessful,
  isWaafiFailureCode,
  mapResponseCodeToStatus,
  resolveFailedWaafiStatus,
  reversePurchase,
  truncateWaafiAmount,
  validateWaafiReferenceId,
  waafiMessageContextFromResponse,
  WAAFI_STALE_PROCESSING_MS,
  type WaafiPayResponse,
} from "@/services/waafipay.service";
import type { WaafiPayWebhookPayload } from "@/services/waafipay-webhook.service";

export class WaafiPayInvoiceError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
    public readonly statusCode = 400,
    public readonly data?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "WaafiPayInvoiceError";
  }
}

export function generateWaafiReferenceId(invoiceId: string): string {
  const suffix = Date.now().toString(36);
  const ref = `INV-${invoiceId.slice(-8)}-${suffix}`.replace(
    /[^a-zA-Z0-9._-]/g,
    "",
  );
  if (!validateWaafiReferenceId(ref)) {
    throw new WaafiPayInvoiceError("Failed to generate valid payment reference");
  }
  return ref.slice(0, 64);
}

export async function isWaafiPayConfigured(companyId: string): Promise<boolean> {
  const creds = await getCompanyWaafiPayCredentials(companyId);
  return creds !== null;
}

export async function getOrCreateWaafiPayPaymentMethod(companyId: string) {
  const existing = await prisma.paymentMethod.findFirst({
    where: {
      companyId,
      isDeleted: false,
      name: { equals: "WaafiPay", mode: "insensitive" },
    },
  });
  if (existing) return existing;

  return prisma.paymentMethod.create({
    data: {
      companyId,
      name: "WaafiPay",
      description: "Mobile wallet payments via WaafiPay (EVC/ZAAD)",
      isActive: true,
    },
  });
}

export async function resolveWaafiPayAccountId(companyId: string): Promise<string> {
  const settings = await prisma.companyWaafiPaySettings.findUnique({
    where: { companyId },
  });

  if (settings?.defaultAccountId) {
    const configured = await prisma.account.findFirst({
      where: {
        id: settings.defaultAccountId,
        companyId,
        isDeleted: false,
        isActive: true,
      },
    });
    if (configured) return configured.id;
  }

  // WaafiPay settles into mobile money: prefer a Mobile Money account, else a bank one.
  const fallbackWhere = { companyId, isDeleted: false, isActive: true };
  const fallback =
    (await prisma.account.findFirst({
      where: { ...fallbackWhere, type: "MOBILE_MONEY" },
      orderBy: { createdAt: "asc" },
    })) ??
    (await prisma.account.findFirst({
      where: { ...fallbackWhere, type: { in: ["BANK", "ASSET"] } },
      orderBy: { createdAt: "asc" },
    }));

  if (!fallback) {
    throw new WaafiPayInvoiceError(
      "No active Cash & Bank Account configured for WaafiPay deposits. Add a mobile-money or bank account under Financial → Cash & Bank, or set a default in WaafiPay settings.",
      "NO_ACCOUNT",
      503,
    );
  }

  return fallback.id;
}

function resolvePaymentStatus(
  amount: number,
  outstanding: number,
): FinancialPaymentStatus {
  return amount >= outstanding ? "PAID" : "PARTIAL";
}

function mapWaafiStatus(
  responseCode: string,
  state?: string,
): WaafiPayTransactionStatus {
  const mapped = mapResponseCodeToStatus(responseCode, state);
  if (mapped === "COMPLETED") return WaafiPayTransactionStatus.COMPLETED;
  if (mapped === "FAILED") return WaafiPayTransactionStatus.FAILED;
  if (mapped === "CANCELLED") return WaafiPayTransactionStatus.CANCELLED;
  if (mapped === "PENDING") return WaafiPayTransactionStatus.PENDING;
  return WaafiPayTransactionStatus.PROCESSING;
}

async function markWaafiTransactionTerminal(
  txId: string,
  responseCode: string,
  responseMsg?: string | null,
  rawResponse?: WaafiPayResponse | null,
): Promise<WaafiPayTransactionStatus> {
  const resolved = resolveFailedWaafiStatus(responseCode);
  const status =
    resolved === "CANCELLED"
      ? WaafiPayTransactionStatus.CANCELLED
      : WaafiPayTransactionStatus.FAILED;
  const friendlyMsg = getUserFriendlyWaafiMessage(
    responseCode,
    rawResponse
      ? waafiMessageContextFromResponse(rawResponse)
      : (responseMsg ?? undefined),
  );

  await prisma.waafiPayTransaction.update({
    where: { id: txId },
    data: {
      status,
      responseCode,
      responseMsg: friendlyMsg,
      rawResponse: rawResponse
        ? (rawResponse as unknown as Prisma.InputJsonValue)
        : undefined,
      completedAt: new Date(),
    },
  });

  return status;
}

function isWaafiTransactionStale(updatedAt: Date): boolean {
  return Date.now() - updatedAt.getTime() > WAAFI_STALE_PROCESSING_MS;
}

/** Fail stale or errored in-flight transactions so new attempts are not blocked. */
export async function reconcileInFlightWaafiTransactions(
  invoiceId: string,
): Promise<void> {
  const inFlight = await prisma.waafiPayTransaction.findMany({
    where: {
      invoiceId,
      status: { in: ["PENDING", "PROCESSING"] },
    },
  });

  for (const tx of inFlight) {
    const raw = tx.rawResponse as WaafiPayResponse | null;
    const responseCode = raw?.responseCode ?? tx.responseCode ?? "";

    if (raw && isPaymentSuccessful(raw)) {
      try {
        await finalizeWaafiPayTransaction(tx.referenceId, raw);
      } catch (error) {
        Logger.warn("WaafiPay reconcile finalize", {
          referenceId: tx.referenceId,
          error: error instanceof Error ? error.message : String(error),
        });
        // The customer approved, but the payment and its books did not save.
        await raisePostingFailure({
          companyId: tx.companyId,
          operation: POSTING_FAILURE_OPERATION.WAAFI_RECONCILE_FINALIZE,
          sourceType: "WAAFI_PAY_TRANSACTION",
          sourceId: tx.referenceId,
          error,
        });
      }
      continue;
    }

    if (responseCode && isWaafiFailureCode(responseCode)) {
      await markWaafiTransactionTerminal(
        tx.id,
        responseCode,
        raw?.responseMsg ?? tx.responseMsg,
        raw,
      );
      continue;
    }

    if (isWaafiTransactionStale(tx.updatedAt)) {
      await markWaafiTransactionTerminal(
        tx.id,
        "5309",
        "Payment timed out — no response received within 5 minutes",
        raw,
      );
    }
  }
}

function isWaafiPayPaymentMethod(name?: string | null): boolean {
  return name?.trim().toLowerCase() === "waafipay";
}

async function reverseFinancialPaymentForRefund(input: {
  companyId: string;
  paymentId: string;
  refundAmount: number;
  reason?: string;
  waafiRawResponse?: WaafiPayResponse | null;
}): Promise<{
  paymentId: string;
  invoiceId?: string | null;
  invoiceBalance?: number;
}> {
  const payment = await prisma.financialPayment.findFirst({
    where: {
      id: input.paymentId,
      companyId: input.companyId,
      isDeleted: false,
    },
    include: {
      paymentMethod: { select: { name: true } },
    },
  });

  if (!payment) {
    throw new WaafiPayInvoiceError("Payment not found", "NOT_FOUND", 404);
  }

  if (payment.status === "REFUNDED") {
    const invoice = payment.invoiceId
      ? await prisma.invoice.findUnique({
          where: { id: payment.invoiceId },
          select: { balance: true },
        })
      : null;
    return {
      paymentId: payment.id,
      invoiceId: payment.invoiceId,
      invoiceBalance: invoice?.balance,
    };
  }

  if (
    !payment.gatewayReference &&
    !isWaafiPayPaymentMethod(payment.paymentMethod.name)
  ) {
    throw new WaafiPayInvoiceError(
      "Only WaafiPay payments can be refunded through this action",
      "NOT_WAAFI_PAYMENT",
    );
  }

  const refundNote = `Refunded ${new Date().toISOString().slice(0, 10)}`;
  const updatedNotes = payment.notes
    ? `${payment.notes}\n${refundNote}${input.reason ? ` — ${input.reason}` : ""}`
    : `${refundNote}${input.reason ? ` — ${input.reason}` : ""}`;

  // Marked refunded, the refund out of its Cash & Bank Account, its rent share
  // off the Owner Ledger, its Journal Entry reversed and its Invoice refreshed:
  // all in one transaction.
  const { invoice: updatedInvoice } = await withCashAndBankTransaction((db) =>
    refundPaymentInBooks(db, {
      companyId: input.companyId,
      payment,
      refundAmount: input.refundAmount,
      notes: updatedNotes,
      reason: input.reason ?? "WaafiPay refund",
      cashDescription: `WaafiPay refund ${payment.receiptNumber}`,
    }),
  );
  await afterPaymentCommitted(updatedInvoice);
  const invoiceBalance: number | undefined = updatedInvoice?.balance;

  if (payment.gatewayReference) {
    const waafiTx = await prisma.waafiPayTransaction.findUnique({
      where: { referenceId: payment.gatewayReference },
    });

    if (waafiTx) {
      const existingRaw =
        waafiTx.rawResponse && typeof waafiTx.rawResponse === "object"
          ? (waafiTx.rawResponse as Record<string, unknown>)
          : {};

      await prisma.waafiPayTransaction.update({
        where: { id: waafiTx.id },
        data: {
          status: WaafiPayTransactionStatus.REFUNDED,
          responseMsg: input.reason ?? "Payment refunded",
          completedAt: new Date(),
          rawResponse: input.waafiRawResponse
            ? ({
                ...existingRaw,
                refund: input.waafiRawResponse,
              } as unknown as Prisma.InputJsonValue)
            : waafiTx.rawResponse ?? undefined,
        },
      });
    }
  }

  Logger.info(`WaafiPay payment refunded: ${payment.id}`);

  return {
    paymentId: payment.id,
    invoiceId: payment.invoiceId,
    invoiceBalance,
  };
}

export async function refundWaafiPayPayment(input: {
  companyId: string;
  paymentId: string;
  amount?: number;
}): Promise<{
  paymentId: string;
  amount: number;
  referenceId?: string;
  status: "REFUNDED";
  invoiceBalance?: number;
}> {
  const configured = await isWaafiPayConfigured(input.companyId);
  if (!configured) {
    throw new WaafiPayInvoiceError(
      "WaafiPay is not configured. Add merchant credentials in Settings → Integrations.",
      "NOT_CONFIGURED",
      503,
    );
  }

  const payment = await prisma.financialPayment.findFirst({
    where: {
      id: input.paymentId,
      companyId: input.companyId,
      isDeleted: false,
    },
    include: {
      paymentMethod: { select: { name: true } },
      tenant: { select: { displayName: true } },
    },
  });

  if (!payment) {
    throw new WaafiPayInvoiceError("Payment not found", "NOT_FOUND", 404);
  }

  if (payment.status === "REFUNDED") {
    throw new WaafiPayInvoiceError(
      "This payment has already been refunded",
      "ALREADY_REFUNDED",
    );
  }

  if (
    !payment.gatewayReference &&
    !isWaafiPayPaymentMethod(payment.paymentMethod.name)
  ) {
    throw new WaafiPayInvoiceError(
      "Only WaafiPay payments can be refunded",
      "NOT_WAAFI_PAYMENT",
    );
  }

  const waafiTx = payment.gatewayReference
    ? await prisma.waafiPayTransaction.findUnique({
        where: { referenceId: payment.gatewayReference },
      })
    : await prisma.waafiPayTransaction.findFirst({
        where: {
          companyId: input.companyId,
          financialPaymentId: payment.id,
          status: WaafiPayTransactionStatus.COMPLETED,
        },
      });

  if (!waafiTx || waafiTx.status !== WaafiPayTransactionStatus.COMPLETED) {
    throw new WaafiPayInvoiceError(
      "Only completed WaafiPay payments can be refunded",
      "NOT_REFUNDABLE",
    );
  }

  const refundAmount = truncateWaafiAmount(input.amount ?? payment.amount);
  if (refundAmount <= 0) {
    throw new WaafiPayInvoiceError(
      "Refund amount must be greater than zero",
      "INVALID_AMOUNT",
    );
  }
  if (refundAmount > payment.amount) {
    throw new WaafiPayInvoiceError(
      "Refund amount cannot exceed the paid amount",
      "INVALID_AMOUNT",
    );
  }

  const transactionId =
    extractWaafiTransactionId(waafiTx.rawResponse) ??
    waafiTx.waafiRequestId?.trim();

  if (!transactionId) {
    throw new WaafiPayInvoiceError(
      "WaafiPay transaction ID not found for this payment. Cannot process refund.",
      "MISSING_TRANSACTION_ID",
    );
  }

  const waafiResponse = await reversePurchase({
    companyId: input.companyId,
    transactionId,
    description: `Refund ${payment.receiptNumber}`,
  });

  const reversalSucceeded =
    waafiResponse.responseCode === "2001" &&
    isPaymentSuccessful(waafiResponse);

  if (!reversalSucceeded) {
    throw new WaafiPayInvoiceError(
      getUserFriendlyWaafiMessage(
        waafiResponse.responseCode ?? "",
        waafiMessageContextFromResponse(waafiResponse),
      ),
      "REFUND_FAILED",
      502,
      { responseCode: waafiResponse.responseCode },
    );
  }

  const reversed = await reverseFinancialPaymentForRefund({
    companyId: input.companyId,
    paymentId: payment.id,
    refundAmount,
    reason: "Refund processed via WaafiPay",
    waafiRawResponse: waafiResponse,
  });

  return {
    paymentId: reversed.paymentId,
    amount: refundAmount,
    referenceId: payment.gatewayReference ?? waafiTx.referenceId,
    status: "REFUNDED",
    invoiceBalance: reversed.invoiceBalance,
  };
}

async function resolveWaafiRefundTarget(input: {
  companyId: string;
  referenceId?: string;
  transactionId?: string;
  amount?: number;
}) {
  if (input.referenceId) {
    const byReference = await prisma.waafiPayTransaction.findUnique({
      where: { referenceId: input.referenceId },
      include: {
        invoice: { select: { id: true, balance: true } },
      },
    });
    if (byReference && byReference.companyId === input.companyId) {
      return byReference;
    }

    const byGateway = await prisma.financialPayment.findFirst({
      where: {
        companyId: input.companyId,
        gatewayReference: input.referenceId,
        isDeleted: false,
      },
    });
    if (byGateway?.gatewayReference) {
      const linked = await prisma.waafiPayTransaction.findUnique({
        where: { referenceId: byGateway.gatewayReference },
        include: {
          invoice: { select: { id: true, balance: true } },
        },
      });
      if (linked && linked.companyId === input.companyId) {
        return linked;
      }
    }
  }

  if (input.transactionId) {
    const candidates = await prisma.waafiPayTransaction.findMany({
      where: {
        companyId: input.companyId,
        status: WaafiPayTransactionStatus.COMPLETED,
        financialPaymentId: { not: null },
      },
      take: 50,
      orderBy: { completedAt: "desc" },
      include: {
        invoice: { select: { id: true, balance: true } },
      },
    });

    for (const tx of candidates) {
      const purchaseTxId = extractWaafiTransactionId(tx.rawResponse);
      if (purchaseTxId === input.transactionId) return tx;
    }
  }

  if (input.amount != null) {
    const byAmount = await prisma.waafiPayTransaction.findFirst({
      where: {
        companyId: input.companyId,
        status: WaafiPayTransactionStatus.COMPLETED,
        amount: input.amount,
        financialPaymentId: { not: null },
      },
      orderBy: { completedAt: "desc" },
      include: {
        invoice: { select: { id: true, balance: true } },
      },
    });
    if (byAmount) return byAmount;
  }

  return null;
}

export async function cancelWaafiPayTransaction(input: {
  companyId: string;
  invoiceId: string;
  referenceId: string;
}): Promise<{ referenceId: string; status: WaafiPayTransactionStatus }> {
  const tx = await prisma.waafiPayTransaction.findUnique({
    where: { referenceId: input.referenceId },
  });

  if (
    !tx ||
    tx.companyId !== input.companyId ||
    tx.invoiceId !== input.invoiceId
  ) {
    throw new WaafiPayInvoiceError("Payment transaction not found", "NOT_FOUND", 404);
  }

  if (
    tx.status !== WaafiPayTransactionStatus.PENDING &&
    tx.status !== WaafiPayTransactionStatus.PROCESSING
  ) {
    return { referenceId: tx.referenceId, status: tx.status };
  }

  await markWaafiTransactionTerminal(
    tx.id,
    "5306",
    "Payment cancelled — you can start a new attempt",
    tx.rawResponse as WaafiPayResponse | null,
  );

  return {
    referenceId: tx.referenceId,
    status: WaafiPayTransactionStatus.CANCELLED,
  };
}

export async function finalizeWaafiPayTransaction(
  referenceId: string,
  waafiResponse?: WaafiPayResponse,
): Promise<{
  transactionId: string;
  financialPaymentId?: string;
  status: WaafiPayTransactionStatus;
  alreadyCompleted: boolean;
}> {
  const tx = await prisma.waafiPayTransaction.findUnique({
    where: { referenceId },
    include: {
      invoice: true,
    },
  });

  if (!tx) {
    throw new WaafiPayInvoiceError("Payment transaction not found", "NOT_FOUND", 404);
  }

  if (tx.status === WaafiPayTransactionStatus.COMPLETED && tx.financialPaymentId) {
    return {
      transactionId: tx.id,
      financialPaymentId: tx.financialPaymentId,
      status: tx.status,
      alreadyCompleted: true,
    };
  }

  if (
    tx.status === WaafiPayTransactionStatus.FAILED ||
    tx.status === WaafiPayTransactionStatus.CANCELLED
  ) {
    return {
      transactionId: tx.id,
      status: tx.status,
      alreadyCompleted: false,
    };
  }

  const response = waafiResponse ?? (tx.rawResponse as WaafiPayResponse | null);
  const responseCode = response?.responseCode ?? tx.responseCode ?? "";

  if (!isPaymentSuccessful(response ?? { responseCode, params: {} })) {
    const failedStatus =
      resolveFailedWaafiStatus(responseCode) === "CANCELLED"
        ? WaafiPayTransactionStatus.CANCELLED
        : WaafiPayTransactionStatus.FAILED;

    await prisma.waafiPayTransaction.update({
      where: { id: tx.id },
      data: {
        status: failedStatus,
        responseCode: responseCode || tx.responseCode,
        responseMsg: getUserFriendlyWaafiMessage(
          responseCode,
          response ? getErrorMessage(response) : (tx.responseMsg ?? undefined),
        ),
        rawResponse: response
          ? (response as unknown as Prisma.InputJsonValue)
          : tx.rawResponse ?? undefined,
        completedAt: new Date(),
      },
    });

    return {
      transactionId: tx.id,
      status: failedStatus,
      alreadyCompleted: false,
    };
  }

  const existingPayment = await prisma.financialPayment.findFirst({
    where: {
      companyId: tx.companyId,
      gatewayReference: referenceId,
      isDeleted: false,
    },
  });

  if (existingPayment) {
    await prisma.waafiPayTransaction.update({
      where: { id: tx.id },
      data: {
        status: WaafiPayTransactionStatus.COMPLETED,
        financialPaymentId: existingPayment.id,
        completedAt: new Date(),
      },
    });

    return {
      transactionId: tx.id,
      financialPaymentId: existingPayment.id,
      status: WaafiPayTransactionStatus.COMPLETED,
      alreadyCompleted: true,
    };
  }

  const invoice = tx.invoice;
  if (!invoice || invoice.isDeleted) {
    throw new WaafiPayInvoiceError("Linked invoice not found", "INVOICE_NOT_FOUND", 404);
  }

  const [paymentMethod, accountId, receiptNumber] = await Promise.all([
    getOrCreateWaafiPayPaymentMethod(tx.companyId),
    resolveWaafiPayAccountId(tx.companyId),
    generateReceiptNumber(tx.companyId),
  ]);

  const paidAt = new Date();
  const outstanding = invoice.balance;
  const paymentStatus = resolvePaymentStatus(tx.amount, outstanding);
  // Online payments take the default split (deposit → rent → utilities).
  const allocation = await resolveNewPaymentAllocation({
    companyId: tx.companyId,
    invoice,
    amount: tx.amount,
    // The money has already been taken; never reject it here.
    allowOverpayment: true,
  });

  // The Payment and the money landing in its Cash & Bank Account save together.
  const payment = await withCashAndBankTransaction(async (db) => {
    const created = await db.financialPayment.create({
      data: {
        companyId: tx.companyId,
        invoiceId: tx.invoiceId,
        tenantId: tx.tenantId,
        unitId: invoice.unitId,
        leaseId: invoice.leaseId,
        amount: tx.amount,
        billedAmount: invoice.totalAmount,
        ...chargesToPaymentFields(allocation),
        paymentMethodId: paymentMethod.id,
        accountId,
        paymentMonth: calendarMonthKey(invoice.periodStartDate),
        paymentPeriod: `${invoice.periodStartDate.toISOString().slice(0, 10)} – ${invoice.periodEndDate.toISOString().slice(0, 10)}`,
        paidAt,
        status: paymentStatus,
        receiptNumber,
        notes: `WaafiPay · ${referenceId}`,
        gatewayReference: referenceId,
        recordedById: tx.initiatedByUserId,
      },
    });

    await postCashAndBank(db, {
      companyId: tx.companyId,
      entries: planPaymentEntries({ accountId, amount: tx.amount }),
      description: `WaafiPay payment ${receiptNumber}`,
      referenceType: CASH_AND_BANK_REFERENCE.PAYMENT,
      referenceId: created.id,
    });

    const books = await recordPaymentInBooks(db, {
      companyId: tx.companyId,
      payment: { ...created, unitId: invoice.unitId },
      allocation,
      recordedById: tx.initiatedByUserId,
    });
    return { ...created, books };
  });
  await afterPaymentCommitted(payment.books.invoice);

  await prisma.waafiPayTransaction.update({
    where: { id: tx.id },
    data: {
      status: WaafiPayTransactionStatus.COMPLETED,
      financialPaymentId: payment.id,
      responseCode: responseCode || "2001",
      responseMsg: response?.responseMsg ?? "Payment successful",
      waafiRequestId:
        extractWaafiTransactionId(response) ??
        (response?.params?.requestId
          ? String(response.params.requestId)
          : tx.waafiRequestId),
      rawResponse: response
        ? (response as unknown as Prisma.InputJsonValue)
        : tx.rawResponse ?? undefined,
      completedAt: new Date(),
    },
  });

  Logger.info(`WaafiPay payment finalized: ${referenceId} → ${payment.id}`);

  return {
    transactionId: tx.id,
    financialPaymentId: payment.id,
    status: WaafiPayTransactionStatus.COMPLETED,
    alreadyCompleted: false,
  };
}

export async function initiateInvoiceWaafiPayment(input: {
  companyId: string;
  invoiceId: string;
  tenantId: string;
  phone: string;
  amount?: number;
  initiatedByUserId?: string;
  /** Tenant portal: allow online pay for any open invoice when Waafi is configured */
  fromTenantPortal?: boolean;
}): Promise<{
  referenceId: string;
  transactionId: string;
  status: WaafiPayTransactionStatus;
  responseCode: string;
  responseMsg: string;
  financialPaymentId?: string;
}> {
  const { companyId, invoiceId, tenantId, phone, initiatedByUserId } = input;

  const configured = await isWaafiPayConfigured(companyId);
  if (!configured) {
    throw new WaafiPayInvoiceError(
      "WaafiPay is not configured. Add merchant credentials in Settings → Integrations.",
      "NOT_CONFIGURED",
      503,
    );
  }

  const invoice = await prisma.invoice.findFirst({
    where: {
      id: invoiceId,
      companyId,
      tenantId,
      isDeleted: false,
    },
  });

  if (!invoice) {
    throw new WaafiPayInvoiceError("Invoice not found", "INVOICE_NOT_FOUND", 404);
  }

  if (!input.fromTenantPortal && !invoice.allowWaafiPay) {
    throw new WaafiPayInvoiceError(
      "Online payment is not enabled for this invoice",
      "WAAFI_DISABLED",
    );
  }

  if (invoice.status === "CANCELLED" || invoice.status === "PAID") {
    throw new WaafiPayInvoiceError(
      "This invoice cannot accept payments",
      "INVOICE_CLOSED",
    );
  }

  if (invoice.balance <= 0) {
    throw new WaafiPayInvoiceError("Invoice has no outstanding balance", "NO_BALANCE");
  }

  await reconcileInFlightWaafiTransactions(invoiceId);

  const blocking = await prisma.waafiPayTransaction.findFirst({
    where: {
      invoiceId,
      status: { in: ["PENDING", "PROCESSING"] },
    },
  });

  if (blocking) {
    throw new WaafiPayInvoiceError(
      "A payment is already in progress for this invoice. Wait for the customer to approve, or cancel the pending attempt and try again.",
      "PAYMENT_IN_PROGRESS",
      409,
      {
        referenceId: blocking.referenceId,
        transactionId: blocking.id,
        status: blocking.status,
        phone: blocking.phone,
        amount: blocking.amount,
      },
    );
  }

  const payAmount = truncateWaafiAmount(
    input.amount != null ? Math.min(input.amount, invoice.balance) : invoice.balance,
  );

  if (payAmount <= 0) {
    throw new WaafiPayInvoiceError("Payment amount must be greater than zero", "INVALID_AMOUNT");
  }

  const settings = await prisma.companyWaafiPaySettings.findUnique({
    where: { companyId },
  });

  const referenceId = generateWaafiReferenceId(invoiceId);
  const currency = settings?.defaultCurrency ?? "USD";
  const description = `Invoice ${invoice.invoiceNumber}`;

  const normalizedPhone = normalizeWaafiPhoneNumber(phone);

  const tx = await prisma.waafiPayTransaction.create({
    data: {
      companyId,
      invoiceId,
      tenantId,
      referenceId,
      amount: payAmount,
      currency,
      phone: normalizedPhone,
      status: WaafiPayTransactionStatus.PENDING,
      initiatedByUserId,
    },
  });

  let waafiResponse: WaafiPayResponse;

  try {
    waafiResponse = await initiatePurchase({
      companyId,
      amount: payAmount,
      phone: normalizedPhone,
      referenceId,
      description,
      currency,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to initiate payment";

    await prisma.waafiPayTransaction.update({
      where: { id: tx.id },
      data: {
        status: WaafiPayTransactionStatus.FAILED,
        responseMsg: message,
        completedAt: new Date(),
      },
    });

    throw new WaafiPayInvoiceError(message, "INITIATE_FAILED", 502);
  }

  const responseCode = waafiResponse.responseCode ?? "";
  const responseState = extractWaafiPaymentState(waafiResponse);
  const mappedStatus = mapWaafiStatus(responseCode, responseState);
  const userMessage = getUserFriendlyWaafiMessage(
    responseCode,
    waafiMessageContextFromResponse(waafiResponse),
  );

  await prisma.waafiPayTransaction.update({
    where: { id: tx.id },
    data: {
      status: mappedStatus,
      responseCode,
      responseMsg: userMessage,
      waafiRequestId: waafiResponse.params?.requestId
        ? String(waafiResponse.params.requestId)
        : undefined,
      rawResponse: waafiResponse as unknown as Prisma.InputJsonValue,
      completedAt:
        mappedStatus === WaafiPayTransactionStatus.FAILED ||
        mappedStatus === WaafiPayTransactionStatus.CANCELLED
          ? new Date()
          : undefined,
    },
  });

  if (isPaymentSuccessful(waafiResponse)) {
    const finalized = await finalizeWaafiPayTransaction(referenceId, waafiResponse);
    return {
      referenceId,
      transactionId: tx.id,
      status: WaafiPayTransactionStatus.COMPLETED,
      responseCode,
      responseMsg: waafiResponse.responseMsg ?? "Payment successful",
      financialPaymentId: finalized.financialPaymentId,
    };
  }

  if (mappedStatus === WaafiPayTransactionStatus.FAILED ||
    mappedStatus === WaafiPayTransactionStatus.CANCELLED) {
    return {
      referenceId,
      transactionId: tx.id,
      status: mappedStatus,
      responseCode,
      responseMsg: userMessage,
    };
  }

  return {
    referenceId,
    transactionId: tx.id,
    status: mappedStatus,
    responseCode,
    responseMsg: userMessage,
  };
}

export async function getWaafiPayTransactionStatus(referenceId: string) {
  const tx = await prisma.waafiPayTransaction.findUnique({
    where: { referenceId },
    include: {
      invoice: {
        select: {
          id: true,
          invoiceNumber: true,
          balance: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
        },
      },
    },
  });

  if (!tx) return null;

  if (
    tx.status === WaafiPayTransactionStatus.PROCESSING ||
    tx.status === WaafiPayTransactionStatus.PENDING
  ) {
    const raw = tx.rawResponse as WaafiPayResponse | null;
    const responseCode = raw?.responseCode ?? tx.responseCode ?? "";

    if (raw && isPaymentSuccessful(raw)) {
      const finalized = await finalizeWaafiPayTransaction(referenceId, raw);
      return prisma.waafiPayTransaction.findUnique({
        where: { referenceId },
        include: {
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              balance: true,
              status: true,
              totalAmount: true,
              paidAmount: true,
            },
          },
        },
      }).then((updated) => ({
        ...updated!,
        financialPaymentId: finalized.financialPaymentId ?? updated!.financialPaymentId,
      }));
    }

    if (responseCode && isWaafiFailureCode(responseCode)) {
      const terminalStatus = await markWaafiTransactionTerminal(
        tx.id,
        responseCode,
        raw?.responseMsg ?? tx.responseMsg,
        raw,
      );
      return prisma.waafiPayTransaction.findUnique({
        where: { referenceId },
        include: {
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              balance: true,
              status: true,
              totalAmount: true,
              paidAmount: true,
            },
          },
        },
      }).then((updated) => ({
        ...updated!,
        status: terminalStatus,
      }));
    }

    if (isWaafiTransactionStale(tx.updatedAt)) {
      const terminalStatus = await markWaafiTransactionTerminal(
        tx.id,
        "5309",
        "Payment timed out — no response received within 5 minutes",
        raw,
      );
      return prisma.waafiPayTransaction.findUnique({
        where: { referenceId },
        include: {
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              balance: true,
              status: true,
              totalAmount: true,
              paidAmount: true,
            },
          },
        },
      }).then((updated) => ({
        ...updated!,
        status: terminalStatus,
      }));
    }
  }

  return tx;
}

/** Map WaafiPay HPP webhook payment.status to API_PURCHASE-style response codes. */
export function mapHppPaymentStatusToWaafiResponse(
  referenceId: string,
  status: string,
): WaafiPayResponse {
  const normalized = status.trim().toUpperCase();
  switch (normalized) {
    case "APPROVED":
      return {
        responseCode: "2001",
        responseMsg: "Payment approved",
        params: { referenceId, state: "SUCCESS" },
      };
    case "CANCELED":
      return {
        responseCode: "5306",
        responseMsg: "Customer canceled the transaction",
        params: { referenceId },
      };
    case "DECLINED":
      return {
        responseCode: "5310",
        responseMsg: "Customer declined the payment",
        params: { referenceId },
      };
    case "EXPIRED":
    case "TIMEOUT":
      return {
        responseCode: "5309",
        responseMsg: "Payment timed out",
        params: { referenceId },
      };
    case "FAILED":
    default:
      return {
        responseCode: "5399",
        responseMsg: "Payment failed",
        params: { referenceId },
      };
  }
}

export async function handleWaafiPayHppWebhook(input: {
  companyId: string;
  payload: WaafiPayWebhookPayload;
  rawPayload: Prisma.InputJsonValue;
}): Promise<{ handled: boolean; referenceId?: string }> {
  const { companyId, payload, rawPayload } = input;
  const event = payload.event;

  if (event === "refund") {
    const paymentStatus = payload.payment?.status?.trim().toUpperCase() ?? "";
    const referenceId = payload.payment?.reference_id?.trim();
    const transactionId = payload.payment?.transaction_id?.trim();
    const refundAmount = payload.payment?.amount;

    Logger.info("WaafiPay refund webhook received", {
      companyId,
      transactionId,
      referenceId,
      status: paymentStatus,
      amount: refundAmount,
    });

    const waafiTx = await resolveWaafiRefundTarget({
      companyId,
      referenceId,
      transactionId,
      amount: refundAmount,
    });

    if (!waafiTx?.financialPaymentId) {
      Logger.warn("WaafiPay refund webhook: payment target not found", {
        companyId,
        referenceId,
        transactionId,
      });
      return { handled: true, referenceId };
    }

    const payment = await prisma.financialPayment.findFirst({
      where: {
        id: waafiTx.financialPaymentId,
        companyId,
        isDeleted: false,
      },
    });

    if (!payment) {
      return { handled: true, referenceId: waafiTx.referenceId };
    }

    if (payment.status === "REFUNDED") {
      Logger.info("WaafiPay refund webhook duplicate — payment already refunded", {
        paymentId: payment.id,
        referenceId: waafiTx.referenceId,
      });
      return { handled: true, referenceId: waafiTx.referenceId };
    }

    if (paymentStatus === "APPROVED") {
      const amountToReverse = truncateWaafiAmount(
        refundAmount != null && refundAmount > 0 ? refundAmount : payment.amount,
      );

      await reverseFinancialPaymentForRefund({
        companyId,
        paymentId: payment.id,
        refundAmount: Math.min(amountToReverse, payment.amount),
        reason: "Refund confirmed via WaafiPay webhook",
        waafiRawResponse: {
          responseCode: "2001",
          responseMsg: "Refund approved",
          params: {
            referenceId: referenceId ?? waafiTx.referenceId,
            state: "APPROVED",
            transactionId,
          },
        },
      });
    } else if (["DECLINED", "FAILED", "TIMEOUT"].includes(paymentStatus)) {
      Logger.warn("WaafiPay refund webhook failed", {
        companyId,
        paymentId: payment.id,
        status: paymentStatus,
        transactionId,
      });
    }

    return { handled: true, referenceId: waafiTx.referenceId };
  }

  if (event !== "authorization") {
    Logger.warn("WaafiPay webhook ignored: unsupported event", { companyId, event });
    return { handled: false };
  }

  const referenceId = payload.payment?.reference_id?.trim();
  if (!referenceId) {
    Logger.warn("WaafiPay authorization webhook missing reference_id", { companyId });
    return { handled: false };
  }

  const tx = await prisma.waafiPayTransaction.findUnique({
    where: { referenceId },
  });

  if (!tx || tx.companyId !== companyId) {
    Logger.warn("WaafiPay webhook for unknown reference", { companyId, referenceId });
    return { handled: false, referenceId };
  }

  const paymentStatus = payload.payment?.status?.trim().toUpperCase() ?? "";
  const waafiResponse = mapHppPaymentStatusToWaafiResponse(referenceId, paymentStatus);

  await prisma.waafiPayTransaction.update({
    where: { id: tx.id },
    data: {
      rawResponse: {
        webhook: rawPayload,
        mapped: waafiResponse,
      } as unknown as Prisma.InputJsonValue,
      responseCode: waafiResponse.responseCode || tx.responseCode,
      responseMsg: waafiResponse.responseMsg || tx.responseMsg,
      waafiRequestId: payload.payment?.transaction_id
        ? String(payload.payment.transaction_id)
        : tx.waafiRequestId,
    },
  });

  try {
    await finalizeWaafiPayTransaction(referenceId, waafiResponse);
  } catch (error) {
    if (error instanceof WaafiPayInvoiceError && error.code !== "NOT_FOUND") {
      Logger.warn("WaafiPay webhook finalize", {
        referenceId,
        error: error.message,
      });
    } else {
      throw error;
    }
  }

  return { handled: true, referenceId };
}
