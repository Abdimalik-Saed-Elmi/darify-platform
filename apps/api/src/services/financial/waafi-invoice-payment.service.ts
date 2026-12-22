import {
  FinancialPaymentStatus,
  WaafiPayTransactionStatus,
  type Prisma,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { assertBooksOpenFor } from "@/services/books/books.service";
import Logger from "@/utils/logger";
import { generateReceiptNumber } from "@/services/financial/account-ledger.service";
import {
  doublingPause,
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
  assertInvoiceRentGoesToLiveOwner,
  recordPaymentInBooks,
  refundPaymentInBooks,
} from "@/services/financial/rent-postings.service";
import { JournalRuleError, toCents } from "@/services/books/journal-rules";
import { assertPaymentUtilityShareUnpaid, UtilitySharePaidOutError } from "@/services/supplier/supplier-bill.service";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import { calendarMonthKey } from "@/services/report/billing-month-attribution";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import {
  extractWaafiPaymentState,
  extractWaafiTransactionId,
  getCompanyWaafiPayCredentials,
  getErrorMessage,
  getUserFriendlyWaafiMessage,
  normalizeWaafiPaymentState,
  normalizeWaafiPhoneNumber,
  initiatePurchase,
  isPaymentSuccessful,
  isWaafiFailureCode,
  isWaafiPaymentCompletedState,
  isWaafiRefusalCode,
  mapResponseCodeToStatus,
  resolveFailedWaafiStatus,
  reversePurchase,
  truncateWaafiAmount,
  validateWaafiReferenceId,
  waafiMessageContextFromResponse,
  WaafiOutcomeUnknown,
  databaseNow,
  isWaafiStale,
  webhookAmountMatches,
  type WaafiPayResponse,
} from "@/services/waafipay.service";
import type { WaafiPayWebhookPayload } from "@/services/waafipay-webhook.service";
import { nullOrUnsetArms } from "@/utils/mongo-filters";
import { createAuditLog } from "@/lib/audit-log-writer";
import { ALARM_SOURCE, markAlarmSeen } from "@/services/alarms/alarm-feed.service";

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

/** Searchable log tags for the M1 cases staff must look at (Tier 2). */
export const WAAFI_LATE_APPROVAL_TAG = "[WAAFI_LATE_APPROVAL]";
export const WAAFI_OVERPAYMENT_TAG = "[WAAFI_OVERPAYMENT]";
export const WAAFI_AMOUNT_MISMATCH_TAG = "[WAAFI_AMOUNT_MISMATCH]";
export const WAAFI_LATE_APPROVAL_REFUSED_TAG = "[WAAFI_LATE_APPROVAL_REFUSED]";

/** Why an approval was not recorded (the errorName of its WAAFI_APPROVAL_REFUSED row). */
export const WAAFI_APPROVAL_REFUSAL = {
  AMOUNT_MISMATCH: "AMOUNT_MISMATCH",
  LATE_APPROVAL_UNVERIFIED: "LATE_APPROVAL_UNVERIFIED",
} as const;

class WaafiApprovalRefused extends Error {
  constructor(reason: (typeof WAAFI_APPROVAL_REFUSAL)[keyof typeof WAAFI_APPROVAL_REFUSAL], message: string) {
    super(message);
    this.name = reason;
  }
}

/**
 * Release condition 4: a refused approval leaves a durable, append-only
 * PostingFailure row (operation WAAFI_APPROVAL_REFUSED), not only a log line.
 * The transaction's own fields are later overwritten (the stale auto-fail sets
 * FAILED and a new responseMsg); this row is not. Never throws.
 */
function recordRefusedApproval(
  tx: { companyId: string; referenceId: string },
  reason: (typeof WAAFI_APPROVAL_REFUSAL)[keyof typeof WAAFI_APPROVAL_REFUSAL],
  message: string,
): Promise<void> {
  return raisePostingFailure({
    companyId: tx.companyId,
    operation: POSTING_FAILURE_OPERATION.WAAFI_APPROVAL_REFUSED,
    sourceType: "WAAFI_PAY_TRANSACTION",
    sourceId: tx.referenceId,
    error: new WaafiApprovalRefused(reason, message),
  });
}

/** Why an approval is still unrecorded (the errorName of its WAAFI_APPROVED_NOT_RECORDED row). */
export const WAAFI_APPROVED_NOT_RECORDED = {
  FINALIZE_FAILED: "FINALIZE_FAILED",
  CANCEL_REFUSED: "CANCEL_REFUSED",
  /** A reversal may have reached WaafiPay and its outcome is not known. */
  REFUND_OUTCOME_UNKNOWN: "REFUND_OUTCOME_UNKNOWN",
  /** WaafiPay returned the money and it could not be recorded here. */
  REFUND_NOT_RECORDED: "REFUND_NOT_RECORDED",
  /** A purchase may have reached WaafiPay and its outcome is not known; the attempt stays in the way of a new one. */
  OUTCOME_UNKNOWN: "OUTCOME_UNKNOWN",
  /** WaafiPay's signed message says otherwise than an administrator's settlement. */
  SETTLEMENT_CONTRADICTED: "SETTLEMENT_CONTRADICTED",
} as const;

class WaafiApprovedNotRecorded extends Error {
  constructor(reason: (typeof WAAFI_APPROVED_NOT_RECORDED)[keyof typeof WAAFI_APPROVED_NOT_RECORDED], message: string) {
    super(message);
    this.name = reason;
  }
}

/**
 * R-RC5-2: what a WAAFI_APPROVED_NOT_RECORDED row tells staff to do. Recording
 * an in-flight approval by hand would record it twice, because reconcile or
 * poll records it once the cause is fixed. So the row says the system retries,
 * not to record it by hand, and to follow the runbook's T4 procedure.
 */
const APPROVED_NOT_RECORDED_INSTRUCTION =
  "Do not record it by hand. While the transaction is in flight, the system retries it (reconcile and poll) " +
  "and records it once the cause is fixed; a manual payment would be a second one. " +
  "Follow the runbook's T4 procedure (WaafiPay approvals stored but never recorded).";

/**
 * RC5 (ledger condition N2): the provider approved, so the money was taken,
 * and no payment is recorded. Unlike WAAFI_APPROVAL_REFUSED this is not on
 * purpose: the transaction stays in flight, with its approval stored, for
 * reconcile and poll. The append-only row is how staff learn of it, so a paid
 * approval never sits unrecorded with nobody told. Never throws.
 */
function recordApprovedNotRecorded(
  tx: { companyId: string; referenceId: string },
  reason: (typeof WAAFI_APPROVED_NOT_RECORDED)[keyof typeof WAAFI_APPROVED_NOT_RECORDED],
  message: string,
): Promise<void> {
  return raisePostingFailure({
    companyId: tx.companyId,
    operation: POSTING_FAILURE_OPERATION.WAAFI_APPROVED_NOT_RECORDED,
    sourceType: "WAAFI_PAY_TRANSACTION",
    sourceId: tx.referenceId,
    error: new WaafiApprovedNotRecorded(reason, message),
  });
}

/**
 * RC5 (N2): the approval a transaction's stored provider answer holds, in
 * either stored shape, or null:
 * - top-level { responseCode "2001", params.state SUCCESS/APPROVED }: the
 *   synchronous purchase answer, or a body the old unsigned callback stored;
 * - { webhook, mapped }: the signed, amount-checked webhook's pre-finalize write.
 * The amount refusal's evidence { webhook, refused } is never an approval.
 */
function storedWaafiApproval(raw: unknown): WaafiPayResponse | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as WaafiPayResponse & { mapped?: unknown; refused?: unknown };
  if (r.refused) return null;
  if (isPaymentSuccessful(r)) return r;
  const mapped = r.mapped;
  if (mapped && typeof mapped === "object" && !Array.isArray(mapped) && isPaymentSuccessful(mapped as WaafiPayResponse)) {
    return mapped as WaafiPayResponse;
  }
  return null;
}

/**
 * RC5 (N2): finalize an approval from a path that answers the caller with the
 * error (the synchronous pay call, the signed webhook).
 * If finalize throws after an approval, the WAAFI_APPROVED_NOT_RECORDED row is
 * written and the error is rethrown, so the caller answers exactly as before.
 * Usually the row is still in flight (reconcile and poll retry it); after a
 * signed late approval on CANCELLED/FAILED (RC2) it is not, and only the row
 * and staff will find it.
 * Reconcile keeps its own WAAFI_RECONCILE_FINALIZE row (M4).
 */
export async function finalizeWaafiApprovalOrAlarm(
  tx: { companyId: string; referenceId: string; amount: number; currency: string },
  waafiResponse: WaafiPayResponse,
  via: "the synchronous pay call" | "the signed webhook" | "an administrator's settlement",
  options: { lateApprovalVerified?: boolean; inBooking?: InBooking } = {},
): ReturnType<typeof finalizeWaafiPayTransaction> {
  try {
    return await finalizeWaafiPayTransaction(tx.referenceId, waafiResponse, options);
  } catch (error) {
    if (isPaymentSuccessful(waafiResponse)) {
      await recordApprovedNotRecorded(
        tx,
        WAAFI_APPROVED_NOT_RECORDED.FINALIZE_FAILED,
        `WaafiPay approved ${tx.amount} ${tx.currency} (${via}), but the payment could not be recorded: ` +
          `${error instanceof Error ? error.message : String(error)}. ${APPROVED_NOT_RECORDED_INSTRUCTION} ` +
          `T4 also covers a transaction that has already ended, which the system does not retry.`,
      );
    }
    throw error;
  }
}

class WaafiOverpayment extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OVERPAYMENT";
  }
}

/**
 * Round 4 Q4-5: money taken beyond what the Invoice owed leaves a durable,
 * append-only PostingFailure row (operation WAAFI_OVERPAYMENT), not only the
 * [WAAFI_OVERPAYMENT] log line. The payment itself is recorded as before (the
 * excess on rent); the row is what staff work from to settle it.
 * RC5 (ledger N1): the text never directs staff to the in-system WaafiPay
 * refund. A partial refund reverses the whole Payment and books the part kept
 * as Company Other Income (known-bugs row 11), which takes the Owner's rent.
 * Until Phase 1 fixes that, the excess is settled outside the system or held
 * as credit. Never throws.
 */
function recordOverpayment(
  tx: { companyId: string; referenceId: string },
  o: { invoiceNumber: string; amount: number; outstanding: number },
): Promise<void> {
  const excess = o.amount - o.outstanding;
  return raisePostingFailure({
    companyId: tx.companyId,
    operation: POSTING_FAILURE_OPERATION.WAAFI_OVERPAYMENT,
    sourceType: "WAAFI_PAY_TRANSACTION",
    sourceId: tx.referenceId,
    error: new WaafiOverpayment(
      `WaafiPay took ${o.amount.toFixed(2)} for ${o.invoiceNumber}, which owed ${o.outstanding.toFixed(2)}. ` +
        `The payment was recorded with the excess ${excess.toFixed(2)} on rent. ` +
        `Settle the excess outside the system or hold it as credit; do not use the in-system WaafiPay refund until Phase 1.`,
    ),
  });
}
/** The tolerance the payment allocation allows (charges.ts TOLERANCE). */
const WAAFI_OVERPAY_TOLERANCE = 0.02;

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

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

  try {
    return await prisma.paymentMethod.create({
      data: {
        companyId,
        name: "WaafiPay",
        description: "Mobile wallet payments via WaafiPay (EVC/ZAAD)",
        isActive: true,
      },
    });
  } catch (err) {
    // M1: two finalizes at once both found none; the other one created it.
    if (!isUniqueViolation(err)) throw err;
    return prisma.paymentMethod.findFirstOrThrow({
      where: { companyId, isDeleted: false, name: { equals: "WaafiPay", mode: "insensitive" } },
    });
  }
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
  // In cents: a balance stored as 791.6700000000001 is settled by 791.67.
  return toCents(amount) >= toCents(outstanding) ? "PAID" : "PARTIAL";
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

const IN_FLIGHT_STATUSES: WaafiPayTransactionStatus[] = [
  WaafiPayTransactionStatus.PENDING,
  WaafiPayTransactionStatus.PROCESSING,
];

/**
 * RC4 (ledger condition 1): a status write by a writer that read the
 * transaction as PENDING or PROCESSING. It is a compare-and-set, like the
 * amount refusal's own write: the in-flight condition is in the write itself,
 * so a refusal (or any other settlement) that committed after the writer's
 * read is never overwritten. Returns the status the row holds afterwards.
 */
async function writeIfStillInFlight(
  txId: string,
  data: Prisma.WaafiPayTransactionUpdateManyMutationInput & { status: WaafiPayTransactionStatus },
): Promise<{ written: boolean; status: WaafiPayTransactionStatus }> {
  const moved = await prisma.waafiPayTransaction.updateMany({
    where: { id: txId, status: { in: IN_FLIGHT_STATUSES } },
    data,
  });
  if (moved.count > 0) return { written: true, status: data.status };
  const current = await prisma.waafiPayTransaction.findUnique({
    where: { id: txId },
    select: { status: true, referenceId: true },
  });
  Logger.warn(
    `WaafiPay ${current?.referenceId ?? txId}: no longer in flight (${current?.status ?? "missing"}); ${data.status} not written`,
  );
  return { written: false, status: current?.status ?? data.status };
}

/** No payment was ever recorded for these, and none will be by this attempt. */
const ENDED_WITHOUT_PAYMENT: WaafiPayTransactionStatus[] = [
  WaafiPayTransactionStatus.FAILED,
  WaafiPayTransactionStatus.CANCELLED,
  WaafiPayTransactionStatus.AMOUNT_REFUSED,
];

/** An approved state (SUCCESS/APPROVED) where a client reads one: top-level, params or mapped. */
function carriesApprovedState(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  const params = r.params as Record<string, unknown> | undefined;
  const asState = (v: unknown) => (typeof v === "string" ? v : undefined);
  return (
    isWaafiPaymentCompletedState(asState(params?.state)) ||
    isWaafiPaymentCompletedState(asState(r.state)) ||
    carriesApprovedState(r.mapped)
  );
}

function notRecordedMessage(status: WaafiPayTransactionStatus): string {
  if (status === WaafiPayTransactionStatus.AMOUNT_REFUSED) {
    return "Payment not recorded: WaafiPay reported a different amount for this payment. Staff will check with WaafiPay.";
  }
  if (status === WaafiPayTransactionStatus.FAILED || status === WaafiPayTransactionStatus.CANCELLED) {
    return "Payment not recorded: the approval arrived after this attempt had ended. Staff will check with WaafiPay.";
  }
  return "Payment not recorded yet";
}

/**
 * RC4 (ledger condition 3a): what the API returns of a transaction's stored
 * provider answer. The row keeps the answer, as evidence. But a transaction
 * that isn't COMPLETED is never returned as paid:
 * - FAILED, CANCELLED and AMOUNT_REFUSED are never returned with
 *   responseCode "2001" (it becomes null; the field is nullable and null
 *   already means "no provider answer to show");
 * - no status other than COMPLETED and REFUNDED (both were paid) is returned
 *   with an approved state in rawResponse (top-level, params or mapped). Then
 *   rawResponse is returned as null, and responseMsg (written by the same
 *   approval) as a message saying the payment was not recorded.
 * PENDING/PROCESSING keep "2001": with a waiting state, it is the provider's
 * true "request accepted, approve on your phone".
 * Same keys and types as before (ADR-018); only these values change.
 */
export function presentWaafiTransactionForClient<
  T extends {
    status: WaafiPayTransactionStatus;
    responseCode: string | null;
    responseMsg: string | null;
    rawResponse: Prisma.JsonValue | null;
  },
>(tx: T): T {
  if (
    tx.status === WaafiPayTransactionStatus.COMPLETED ||
    tx.status === WaafiPayTransactionStatus.REFUNDED
  ) {
    return tx;
  }
  let out = tx;
  if (carriesApprovedState(tx.rawResponse)) {
    out = { ...out, rawResponse: null, responseMsg: notRecordedMessage(tx.status) };
  }
  if (ENDED_WITHOUT_PAYMENT.includes(tx.status) && out.responseCode === "2001") {
    out = { ...out, responseCode: null };
  }
  return out;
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

  // RC4: only while still in flight; a refusal that landed after the caller's read wins.
  const written = await writeIfStillInFlight(txId, {
    status,
    responseCode,
    responseMsg: friendlyMsg,
    rawResponse: rawResponse
      ? (rawResponse as unknown as Prisma.InputJsonValue)
      : undefined,
    completedAt: new Date(),
  });

  return written.status;
}

/** What the payer and staff are told while WaafiPay's answer is not known. On the attempt, it is also its mark. */
export const WAAFI_OUTCOME_UNKNOWN_MESSAGE = "We are checking this payment with WaafiPay. Do not pay again.";

const OUTCOME_UNKNOWN_INSTRUCTION =
  "The attempt stays open, and no new one can start on this Invoice. Look in WaafiPay's portal, then use " +
  "\"Settle with WaafiPay\" on the Invoice: money taken records the payment once, not taken lets the payer try again. " +
  "WaafiPay's own signed message, if it comes, settles it by itself.";

type InFlightRow = {
  id: string;
  companyId: string;
  referenceId: string;
  amount: number;
  currency: string;
  status: WaafiPayTransactionStatus;
  responseMsg: string | null;
  outcomeUnknownAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/**
 * THE OUTCOME IS NOT KNOWN (round 2): an attempt in flight that is marked so, or that has had no final answer for longer
 * than every limit, by the database's clock. Nothing ends it by itself: the call that sent it has stopped waiting, but
 * the payer may have approved.
 */
async function isOutcomeUnknown(tx: InFlightRow, now?: Date): Promise<boolean> {
  if (!IN_FLIGHT_STATUSES.includes(tx.status)) return false;
  if (tx.outcomeUnknownAt) return true;
  return isWaafiStale(tx.createdAt, now ?? (await databaseNow()));
}

/**
 * Mark it, and raise the alarm once: the mark is a compare-and-set on the row as it was read, so of two that find it at
 * once, one raises it.
 */
async function markOutcomeUnknown(tx: InFlightRow, why: string): Promise<void> {
  if (tx.outcomeUnknownAt) return;
  const marked = await prisma.waafiPayTransaction.updateMany({
    where: { id: tx.id, status: { in: IN_FLIGHT_STATUSES }, updatedAt: tx.updatedAt },
    // The column decides; the message is what the screens show.
    data: { outcomeUnknownAt: new Date(), responseMsg: WAAFI_OUTCOME_UNKNOWN_MESSAGE },
  });
  if (marked.count === 0) return;
  await recordApprovedNotRecorded(
    tx,
    WAAFI_APPROVED_NOT_RECORDED.OUTCOME_UNKNOWN,
    `WaafiPay was asked for ${tx.amount} ${tx.currency} and its answer is not known: ${why}. ${OUTCOME_UNKNOWN_INSTRUCTION}`,
  );
}

/** WaafiPay answered the purchase request (its answer is stored): only then may an attempt in flight be cancelled. */
const waafiHasAnswered = (tx: { responseCode: string | null; outcomeUnknownAt: Date | null }) => !!tx.responseCode && !tx.outcomeUnknownAt;

const notAnsweredYet = (tx: { referenceId: string; id: string; status: WaafiPayTransactionStatus; phone: string; amount: number }) =>
  new WaafiPayInvoiceError(
    "WaafiPay has not answered this payment yet, so it cannot be cancelled: the payer may still approve it. Wait for WaafiPay's answer, and do not pay again.",
    "NOT_ANSWERED_YET",
    409,
    { referenceId: tx.referenceId, transactionId: tx.id, status: tx.status, phone: tx.phone, amount: tx.amount, cancellable: false },
  );

const outcomeUnknownError = (tx: { referenceId: string; id: string; status: WaafiPayTransactionStatus; phone: string; amount: number }) =>
  new WaafiPayInvoiceError(
    "We are checking an earlier payment of this invoice with WaafiPay. Do not pay again: it is settled when WaafiPay answers, or by an administrator.",
    "OUTCOME_UNKNOWN",
    409,
    { referenceId: tx.referenceId, transactionId: tx.id, status: tx.status, phone: tx.phone, amount: tx.amount, cancellable: false },
  );

/** Settle what WaafiPay has answered, and mark what it has not answered for too long. Nothing in flight is ended by age. */
export async function reconcileInFlightWaafiTransactions(
  invoiceId: string,
): Promise<void> {
  const inFlight = await prisma.waafiPayTransaction.findMany({
    where: {
      invoiceId,
      status: { in: ["PENDING", "PROCESSING"] },
    },
  });
  const now = inFlight.length ? await databaseNow() : new Date();

  for (const tx of inFlight) {
    const raw = tx.rawResponse as WaafiPayResponse | null;
    const responseCode = raw?.responseCode ?? tx.responseCode ?? "";
    // RC5 (N2): either stored shape, so the stale branch below never ends an approval.
    const approval = storedWaafiApproval(tx.rawResponse);

    if (approval) {
      try {
        await finalizeWaafiPayTransaction(tx.referenceId, approval);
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

    if (await isOutcomeUnknown(tx, now)) {
      await markOutcomeUnknown(tx, "nothing final came back from WaafiPay within every limit");
    }
  }
}

function isWaafiPayPaymentMethod(name?: string | null): boolean {
  return name?.trim().toLowerCase() === "waafipay";
}

/** Written inside the database transaction that books the money; committed says it was. */
type InBooking = { write: (db: Prisma.TransactionClient) => Promise<void>; committed: boolean };

async function reverseFinancialPaymentForRefund(input: {
  companyId: string;
  paymentId: string;
  refundAmount: number;
  reason?: string;
  waafiRawResponse?: WaafiPayResponse | null;
  /** Round 3: written in the same database transaction as the refund's books (the settlement's audit entry). */
  inBooking?: InBooking;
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
  // Once: WaafiPay's answer and its own refund message can both be here at the same moment.
  const inBooking = input.inBooking ?? settledBooking({ ...payment, referenceId: payment.gatewayReference ?? "", invoiceId: payment.invoiceId ?? "", currency: "USD" }, input.waafiRawResponse);
  const { invoice: updatedInvoice, alreadyRefunded } = await withCashAndBankTransaction(async (db) => {
    const booked = await refundPaymentInBooks(db, {
      companyId: input.companyId,
      payment,
      refundAmount: input.refundAmount,
      notes: updatedNotes,
      reason: input.reason ?? "WaafiPay refund",
      cashDescription: `WaafiPay refund ${payment.receiptNumber}`,
    });
    if (!booked.alreadyRefunded) await inBooking?.write(db);
    return booked;
  });
  if (inBooking && !alreadyRefunded) inBooking.committed = true;
  await afterPaymentCommitted(updatedInvoice);
  const invoiceBalance: number | undefined = updatedInvoice?.balance;

  if (payment.gatewayReference && !alreadyRefunded) {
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

const REFUND_INSTRUCTION =
  "Do not send the refund again and do not record it by hand: look in WaafiPay's portal, then use " +
  "\"Settle with WaafiPay\" on the payment (returned records the refund once, not returned lets it be asked again). " +
  "When WaafiPay's own refund message arrives, the system records it.";

/** The provider's answer to the reversal, as refundWaafiPayPayment and the refund message store it. */
const storedRefundAnswer = (raw: unknown): WaafiPayResponse | null => {
  const refund = raw && typeof raw === "object" ? (raw as { refund?: WaafiPayResponse }).refund : undefined;
  return refund ?? null;
};
const withRefundAnswer = (raw: unknown, refund: object) =>
  ({ ...(raw && typeof raw === "object" ? raw : {}), refund }) as unknown as Prisma.InputJsonValue;

/** Why a refund WaafiPay has already returned is not recorded here, and what staff do about it. */
function returnedNotRecorded(error: unknown): string {
  const [why, first] =
    error instanceof UtilitySharePaidOutError
      ? [error.share, "Cancel the payout to the supplier first, then press Refund again"]
      : [error instanceof Error ? error.message : String(error), "Press Refund again once the cause is fixed"];
  return `${why.replace(/\.$/, "")}. ${first}: nothing more is sent to WaafiPay, it is only recorded.`;
}

/**
 * WaafiPay's signed message says the money was returned, and it could not be recorded. Its answer is stored and the
 * refund claimed, as `refundWaafiPayPayment` stores its own, so that pressing Refund records it and sends nothing.
 */
async function keepReturnedAnswer(txId: string, answer: WaafiPayResponse): Promise<void> {
  const now = await prisma.waafiPayTransaction.findUniqueOrThrow({ where: { id: txId }, select: { rawResponse: true } });
  const stored = storedRefundAnswer(now.rawResponse);
  if (stored && isPaymentSuccessful(stored)) return;
  await prisma.waafiPayTransaction.updateMany({
    where: { id: txId, status: WaafiPayTransactionStatus.COMPLETED },
    data: { refundClaimedAt: new Date(), rawResponse: withRefundAnswer(purchaseOnly(now.rawResponse), answer) },
  });
}

const REFUSED_STATES = ["DECLINED", "REJECTED", "FAILED", "CANCELLED", "CANCELED"];

/** What WaafiPay said about a reversal. Anything that is not a clear yes or a clear no is unknown. */
function reversalOutcome(response: WaafiPayResponse): "RETURNED" | "REFUSED" | "UNKNOWN" {
  if (isPaymentSuccessful(response)) return "RETURNED";
  const state = normalizeWaafiPaymentState(extractWaafiPaymentState(response));
  return isWaafiRefusalCode(response.responseCode ?? "") || REFUSED_STATES.includes(state) ? "REFUSED" : "UNKNOWN";
}

/** The purchase's own stored answer, without what a refund added to it. */
const purchaseOnly = (raw: unknown): Prisma.InputJsonObject => {
  const { refund: _refund, refundDeclinedAt: _declined, ...purchase } = (raw && typeof raw === "object" ? raw : {}) as Prisma.JsonObject;
  return purchase as Prisma.InputJsonObject;
};

/** The refund may be asked for again: WaafiPay certainly did not return the money. */
const releaseRefundClaim = (txId: string, rawResponse?: Prisma.InputJsonValue) =>
  prisma.waafiPayTransaction.updateMany({
    where: { id: txId, status: WaafiPayTransactionStatus.COMPLETED },
    data: { refundClaimedAt: null, rawResponse },
  });

/**
 * WaafiPay says the refund did not happen: give the claim back, if its outcome was unknown until now. While the
 * reversal is still waiting for its answer, the refusal is kept on the row (refundDeclinedAt), never lost: when that
 * answer turns out unknown, the refusal decides it (sendReversal).
 */
async function releaseUnknownRefund(txId: string): Promise<void> {
  const now = await prisma.waafiPayTransaction.findUniqueOrThrow({
    where: { id: txId },
    select: { rawResponse: true, refundClaimedAt: true },
  });
  const answer = storedRefundAnswer(now.rawResponse);
  if (answer && isPaymentSuccessful(answer)) return;
  if (answer) {
    await releaseRefundClaim(txId, purchaseOnly(now.rawResponse));
  } else if (now.refundClaimedAt && isWaafiStale(now.refundClaimedAt, await databaseNow())) {
    await releaseRefundClaim(txId, purchaseOnly(now.rawResponse));
  } else if (now.refundClaimedAt) {
    await prisma.waafiPayTransaction.updateMany({
      where: { id: txId, status: WaafiPayTransactionStatus.COMPLETED, refundClaimedAt: now.refundClaimedAt },
      data: { rawResponse: { ...purchaseOnly(now.rawResponse), refundDeclinedAt: new Date().toISOString() } },
    });
  }
}

/**
 * ONE REVERSAL PER PAYMENT. Taking the claim is one conditional write, made before WaafiPay is called, so two requests
 * cannot both send one. It is given back only when the reversal certainly failed. Returns the stored answer instead
 * when WaafiPay has already returned the money and only the recording is left to do.
 */
async function claimRefund(tx: { id: string; companyId: string; referenceId: string }): Promise<WaafiPayResponse | null> {
  const claimed = await prisma.waafiPayTransaction.updateMany({
    where: {
      id: tx.id,
      status: WaafiPayTransactionStatus.COMPLETED,
      OR: nullOrUnsetArms("refundClaimedAt", "WaafiPayTransaction"),
    },
    data: { refundClaimedAt: new Date() },
  });
  if (claimed.count > 0) return null;

  const now = await prisma.waafiPayTransaction.findUniqueOrThrow({
    where: { id: tx.id },
    select: { status: true, rawResponse: true, refundClaimedAt: true },
  });
  if (now.status === WaafiPayTransactionStatus.REFUNDED) {
    throw new WaafiPayInvoiceError("This payment has already been refunded", "ALREADY_REFUNDED");
  }
  const answer = storedRefundAnswer(now.rawResponse);
  if (answer && isPaymentSuccessful(answer)) return answer;
  // Claimed, no answer, and too old to be still waiting for one: the process that sent it stopped. Nobody was told.
  if (!answer && now.refundClaimedAt && isWaafiStale(now.refundClaimedAt, await databaseNow())) {
    await recordApprovedNotRecorded(
      tx,
      WAAFI_APPROVED_NOT_RECORDED.REFUND_OUTCOME_UNKNOWN,
      `A refund was started on ${now.refundClaimedAt.toISOString()} and its outcome was never stored. ${REFUND_INSTRUCTION}`,
    );
  }
  throw new WaafiPayInvoiceError(
    "A refund of this payment has already been sent to WaafiPay and its outcome is not known yet. It is not sent again. Check with WaafiPay.",
    "REFUND_IN_PROGRESS",
    409,
  );
}

/** Send the one reversal. Returns WaafiPay's answer only when the money was returned. */
async function sendReversal(
  tx: { id: string; companyId: string; referenceId: string; amount: number; currency: string; rawResponse: Prisma.JsonValue | null },
  transactionId: string,
  description: string,
): Promise<WaafiPayResponse> {
  let response: WaafiPayResponse | null = null;
  let why = "WaafiPay gave no clear answer";
  try {
    response = await reversePurchase({ companyId: tx.companyId, transactionId, description });
  } catch (error) {
    if (!(error instanceof WaafiOutcomeUnknown)) {
      await releaseRefundClaim(tx.id);
      throw error;
    }
    why = error.message;
  }

  const outcome = response ? reversalOutcome(response) : "UNKNOWN";
  if (response && outcome === "RETURNED") return response;
  if (response && outcome === "REFUSED") {
    await releaseRefundClaim(tx.id);
    throw new WaafiPayInvoiceError(
      getUserFriendlyWaafiMessage(
        response.responseCode ?? "",
        waafiMessageContextFromResponse(response),
      ),
      "REFUND_FAILED",
      502,
      { responseCode: response.responseCode },
    );
  }

  // A refusal WaafiPay sent while this call waited for its answer decides it (round 2, point 4).
  const now = await prisma.waafiPayTransaction.findUniqueOrThrow({ where: { id: tx.id }, select: { rawResponse: true, refundClaimedAt: true } });
  const declinedAt = (now.rawResponse as { refundDeclinedAt?: string } | null)?.refundDeclinedAt;
  if (declinedAt && now.refundClaimedAt && new Date(declinedAt) >= now.refundClaimedAt) {
    await releaseRefundClaim(tx.id, purchaseOnly(now.rawResponse));
    throw new WaafiPayInvoiceError("WaafiPay declined the refund. Nothing was returned; it can be asked again.", "REFUND_FAILED", 502);
  }
  await recordApprovedNotRecorded(
    tx,
    WAAFI_APPROVED_NOT_RECORDED.REFUND_OUTCOME_UNKNOWN,
    `A refund of ${tx.amount} ${tx.currency} was sent to WaafiPay and its outcome is not known: ${why}. ${REFUND_INSTRUCTION}`,
  );
  // WaafiPay's own message may have said, while this call waited, that the money was returned (keepReturnedAnswer). That
  // answer, and the amount it names, is kept: an unknown one never takes its place. The write also holds only while the
  // claim is the one read above, as keepReturnedAnswer writes a new one with the answer it keeps.
  const stored = storedRefundAnswer(now.rawResponse);
  if (!(stored && isPaymentSuccessful(stored))) {
    await prisma.waafiPayTransaction.updateMany({
      where: { id: tx.id, status: WaafiPayTransactionStatus.COMPLETED, refundClaimedAt: now.refundClaimedAt },
      data: { rawResponse: withRefundAnswer(now.rawResponse, { outcome: "UNKNOWN", why, answer: response }) },
    });
  }
  throw new WaafiPayInvoiceError(
    "WaafiPay did not confirm the refund. The money may or may not have been returned. Do not send it again: check with WaafiPay.",
    "REFUND_OUTCOME_UNKNOWN",
    504,
  );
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

  const refundAmount = input.amount ?? payment.amount;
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
  // API_REVERSAL takes no amount: WaafiPay returns the whole payment whatever is recorded here.
  if (refundAmount < payment.amount) {
    throw new WaafiPayInvoiceError(
      "WaafiPay can only return the whole payment. Refund all of it, or hand back a part in cash and record that.",
      "PARTIAL_REFUND_NOT_SUPPORTED",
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

  /*
   * THE BOOKS ARE CHECKED BEFORE THE RAIL, NOT AFTER (17 November 2026, from the money review).
   *
   * `reverseFinancialPaymentForRefund` below asserts the books are open, and that assertion is right.
   * But it runs inside the transaction, EIGHTY LINES AFTER `reversePurchase` has really refunded the
   * money at the provider. So a Payment dated before the Books Start Date produced: the provider
   * refunded, the whole transaction rolled back, the Payment still PAID, no cash row, no entry, and no
   * alarm - the WAAFI_APPROVED_NOT_RECORDED family covers approvals and cancels, not refunds. The
   * operator sees "cannot be recorded or changed" and will reasonably press it again.
   *
   * Refusing here costs nothing and happens before anything irreversible. The assertion downstream
   * stays: this is the early door, not a replacement for the lock.
   */
  await assertBooksOpenFor(prisma, input.companyId, payment.paidAt, "This Payment");
  /*
   * AND A UTILITY SHARE ALREADY PAID TO ITS SUPPLIER (the owner, 21 December 2026), for the same reason: refused before
   * WaafiPay is asked to return anything. Read without the Supplier's lock, because a lock cannot be held across a call
   * to WaafiPay; `refundPaymentInBooks` takes the lock and asks again inside the transaction that books the refund.
   */
  try {
    await assertPaymentUtilityShareUnpaid(prisma as unknown as Prisma.TransactionClient, { companyId: input.companyId, paymentId: payment.id, lock: false });
  } catch (error) {
    if (error instanceof UtilitySharePaidOutError) {
      // The money may be back with the payer already, and only its recording be left.
      const answer = storedRefundAnswer(waafiTx.rawResponse);
      const returned = !!answer && isPaymentSuccessful(answer);
      throw new WaafiPayInvoiceError(returned ? `WaafiPay has returned this payment. ${returnedNotRecorded(error)}` : error.message, "UTILITY_SHARE_PAID_OUT", 400);
    }
    throw error;
  }

  const returnedBefore = await claimRefund(waafiTx);
  // What WaafiPay's signed message said it returned, where that message is the stored answer.
  const recordAmount = typeof returnedBefore?.returnedAmount === "number" ? returnedBefore.returnedAmount : refundAmount;
  const waafiResponse = returnedBefore ?? (await sendReversal(waafiTx, transactionId, `Refund ${payment.receiptNumber}`));

  let reversed: Awaited<ReturnType<typeof reverseFinancialPaymentForRefund>>;
  try {
    // Stored before it is recorded: if the recording fails, the next request records it and sends nothing.
    if (!returnedBefore) {
      await prisma.waafiPayTransaction.update({
        where: { id: waafiTx.id },
        data: { rawResponse: withRefundAnswer(waafiTx.rawResponse, waafiResponse) },
      });
    }
    reversed = await reverseFinancialPaymentForRefund({
      companyId: input.companyId,
      paymentId: payment.id,
      refundAmount: recordAmount,
      reason: "Refund processed via WaafiPay",
      waafiRawResponse: waafiResponse,
    });
  } catch (error) {
    await recordApprovedNotRecorded(
      waafiTx,
      WAAFI_APPROVED_NOT_RECORDED.REFUND_NOT_RECORDED,
      `WaafiPay returned ${waafiTx.amount} ${waafiTx.currency}, but the refund could not be recorded: ${returnedNotRecorded(error)}`,
    );
    throw error;
  }

  return {
    paymentId: reversed.paymentId,
    amount: recordAmount,
    referenceId: payment.gatewayReference ?? waafiTx.referenceId,
    status: "REFUNDED",
    invoiceBalance: reversed.invoiceBalance,
  };
}

// ----- round 2: settle with WaafiPay -----
/** What an administrator found in WaafiPay's portal. */
export const WAAFI_SETTLEMENT = {
  TAKEN: "TAKEN",
  NOT_TAKEN: "NOT_TAKEN",
  RETURNED: "RETURNED",
  NOT_RETURNED: "NOT_RETURNED",
} as const;
export type WaafiSettlement = (typeof WAAFI_SETTLEMENT)[keyof typeof WAAFI_SETTLEMENT];
type Settled = { outcome: WaafiSettlement; waafiTransactionId?: string; reason: string; byUserId: string; at: string; by?: { name?: string; email?: string; role?: string } };

/** Round 3: the settlement's audit entry, written in the transaction that books it (or decides it). */
function writeSettlementAudit(
  db: Prisma.TransactionClient,
  tx: { referenceId: string; companyId: string; invoiceId: string; amount: number; currency: string },
  settled: Settled,
): Promise<void> {
  return createAuditLog(
    {
      action: "WAAFIPAY_SETTLED",
      entityType: "WaafiPayTransaction",
      entityId: tx.referenceId,
      companyId: tx.companyId,
      userId: settled.byUserId,
      userName: settled.by?.name,
      userEmail: settled.by?.email,
      userRole: settled.by?.role,
      description: `Settled with WaafiPay as ${settled.outcome}: ${settled.reason}`,
      metadata: { invoiceId: tx.invoiceId, amount: tx.amount, currency: tx.currency, ...settled },
    },
    db,
  ).then(() => undefined);
}

/**
 * What books a settled answer writes its audit entry with: the settlement's own, from the answer it books, whoever books
 * it (the settlement itself, or reconcile and poll after a process died between the two writes).
 */
const settledBooking = (
  tx: { referenceId: string; companyId: string; invoiceId: string; amount: number; currency: string },
  answer: unknown,
): InBooking | undefined => {
  const settled = answer && typeof answer === "object" ? (answer as { settled?: Settled }).settled : undefined;
  return settled ? { committed: false, write: (db) => writeSettlementAudit(db, tx, settled) } : undefined;
};

/** The administrator's settlement a stored answer carries: of the payment (top level), or of its refund. */
const settlementOf = (raw: unknown, of: "payment" | "refund"): Settled | null => {
  const r = (raw && typeof raw === "object" ? raw : {}) as { settled?: Settled; refund?: { settled?: Settled }; refundSettled?: Settled };
  return (of === "payment" ? r.settled : (r.refund?.settled ?? r.refundSettled)) ?? null;
};

/** WaafiPay's signed message says otherwise than the administrator did. Never undoes anything by itself. */
function recordContradiction(tx: { companyId: string; referenceId: string }, settled: Settled, said: string): Promise<void> {
  return recordApprovedNotRecorded(
    tx,
    WAAFI_APPROVED_NOT_RECORDED.SETTLEMENT_CONTRADICTED,
    `An administrator settled this with WaafiPay as ${settled.outcome} on ${settled.at} (${settled.reason}), and WaafiPay's ` +
      `signed message now says ${said}. Nothing was undone. Check WaafiPay's portal again and put it right by hand.`,
  );
}

/**
 * Round 3: WaafiPay's transaction number already on another Invoice payment, of any company. (The platform's own
 * subscription payments go to another merchant account, so a number there is never one of these.)
 */
async function refuseTransactionNumberInUse(waafiTransactionId: string, ownId: string): Promise<void> {
  const taken = await prisma.waafiPayTransaction.findFirst({ where: { waafiRequestId: waafiTransactionId, id: { not: ownId } }, select: { referenceId: true } });
  if (taken) {
    throw new WaafiPayInvoiceError(
      "That WaafiPay transaction number is already on another payment. Check the number in WaafiPay's portal.",
      "TRANSACTION_NUMBER_IN_USE",
      409,
    );
  }
}

const settleConflict = () =>
  new WaafiPayInvoiceError(
    "This was settled a moment ago, by another administrator or by WaafiPay's own message. Look at it again.",
    "SETTLE_CONFLICT",
    409,
  );

/**
 * SETTLE WITH WAAFIPAY (round 2). An administrator has looked in WaafiPay's own portal and says what happened to a payment
 * or a refund whose outcome is not known. Taken or returned is booked once, by the paths that book WaafiPay's own
 * answers; not taken or not returned gives the claim back. The settlement is one conditional write on the row as it was
 * read, so of two administrators, or an administrator and WaafiPay's signed message, one decides. Then the audit entry,
 * and the alarm is closed.
 */
export async function settleWaafiPayTransaction(input: {
  companyId: string;
  invoiceId: string;
  referenceId: string;
  outcome: WaafiSettlement;
  waafiTransactionId?: string;
  reason: string;
  by: { id: string; name?: string; email?: string; role?: string };
}): Promise<{ referenceId: string; status: WaafiPayTransactionStatus; financialPaymentId?: string | null }> {
  // refundClaimedAt is omitted from whole rows (prisma-client-options), so it is asked for by name.
  const tx = await prisma.waafiPayTransaction.findUnique({ where: { referenceId: input.referenceId }, omit: { refundClaimedAt: false } });
  if (!tx || tx.companyId !== input.companyId || tx.invoiceId !== input.invoiceId) {
    throw new WaafiPayInvoiceError("Payment transaction not found", "NOT_FOUND", 404);
  }
  const settled: Settled = {
    outcome: input.outcome,
    waafiTransactionId: input.waafiTransactionId,
    reason: input.reason,
    byUserId: input.by.id,
    at: new Date().toISOString(),
    by: { name: input.by.name, email: input.by.email, role: input.by.role },
  };
  const ofRefund = input.outcome === WAAFI_SETTLEMENT.RETURNED || input.outcome === WAAFI_SETTLEMENT.NOT_RETURNED;
  const notUnknown = (what: string) => new WaafiPayInvoiceError(`${what} Settle it only once we are checking it with WaafiPay.`, "NOT_UNKNOWN", 409);
  let alarm: string;

  // Round 3: WaafiPay's transaction number names one payment or one refund. Typed twice, it would book one payment of
  // WaafiPay's twice.
  if (input.waafiTransactionId) await refuseTransactionNumberInUse(input.waafiTransactionId, tx.id);

  // Round 3: the audit entry is written in the same database transaction as what the settlement books, or decides.
  const audit: InBooking = { committed: false, write: (db) => writeSettlementAudit(db, tx, settled) };
  /** A decision that books nothing: the conditional write and the audit entry, together or not at all. */
  const decide = (where: Prisma.WaafiPayTransactionWhereInput, data: Prisma.WaafiPayTransactionUpdateManyMutationInput) =>
    withCashAndBankTransaction(async (db) => {
      const won = await db.waafiPayTransaction.updateMany({ where, data });
      if (won.count === 0) throw settleConflict();
      await audit.write(db);
    }).then(() => {
      audit.committed = true;
    });

  if (!ofRefund) {
    if (!IN_FLIGHT_STATUSES.includes(tx.status)) throw settleConflict();
    if (storedWaafiApproval(tx.rawResponse) || !(await isOutcomeUnknown(tx))) {
      throw notUnknown("WaafiPay may still answer this payment.");
    }
    alarm = WAAFI_APPROVED_NOT_RECORDED.OUTCOME_UNKNOWN;
    const current = { id: tx.id, status: { in: IN_FLIGHT_STATUSES }, updatedAt: tx.updatedAt };
    if (input.outcome === WAAFI_SETTLEMENT.TAKEN) {
      const approval: WaafiPayResponse = {
        responseCode: "2001",
        responseMsg: "Settled with WaafiPay: money taken",
        params: { state: "APPROVED", referenceId: tx.referenceId, transactionId: input.waafiTransactionId },
        settled,
      };
      // Stored as an approval first, so that a process that dies here leaves it for reconcile and poll to record.
      const won = await prisma.waafiPayTransaction.updateMany({
        where: current,
        data: { responseCode: "2001", responseMsg: approval.responseMsg, waafiRequestId: input.waafiTransactionId, rawResponse: approval as unknown as Prisma.InputJsonValue, outcomeUnknownAt: null },
      });
      if (won.count === 0) throw settleConflict();
      await finalizeWaafiApprovalOrAlarm(tx, approval, "an administrator's settlement", { inBooking: audit });
    } else {
      await decide(current, {
        status: WaafiPayTransactionStatus.FAILED,
        responseMsg: "Settled with WaafiPay: no money taken",
        rawResponse: { settled, before: tx.rawResponse } as unknown as Prisma.InputJsonValue,
        completedAt: new Date(),
        outcomeUnknownAt: null,
      });
    }
  } else {
    if (tx.status === WaafiPayTransactionStatus.REFUNDED) throw new WaafiPayInvoiceError("This payment has already been refunded", "ALREADY_REFUNDED", 409);
    const answer = storedRefundAnswer(tx.rawResponse);
    if (tx.status !== WaafiPayTransactionStatus.COMPLETED || !tx.refundClaimedAt || !tx.financialPaymentId || (answer && isPaymentSuccessful(answer))) {
      throw notUnknown("No refund of this payment is waiting for WaafiPay's answer.");
    }
    if (!answer && !isWaafiStale(tx.refundClaimedAt, await databaseNow())) throw notUnknown("WaafiPay may still answer this refund.");
    if (input.waafiTransactionId === tx.waafiRequestId) {
      throw new WaafiPayInvoiceError("That is the number of the payment itself; give the number of WaafiPay's refund.", "TRANSACTION_NUMBER_IN_USE", 409);
    }
    alarm = WAAFI_APPROVED_NOT_RECORDED.REFUND_OUTCOME_UNKNOWN;
    const current = { id: tx.id, status: WaafiPayTransactionStatus.COMPLETED, refundClaimedAt: tx.refundClaimedAt };
    if (input.outcome === WAAFI_SETTLEMENT.RETURNED) {
      const returned: WaafiPayResponse = { responseCode: "2001", responseMsg: "Settled with WaafiPay: money returned", params: { state: "APPROVED", transactionId: input.waafiTransactionId }, settled };
      const won = await prisma.waafiPayTransaction.updateMany({
        where: current,
        data: { refundClaimedAt: new Date(), rawResponse: withRefundAnswer(purchaseOnly(tx.rawResponse), returned) },
      });
      if (won.count === 0) throw settleConflict();
      const payment = await prisma.financialPayment.findFirstOrThrow({ where: { id: tx.financialPaymentId, companyId: tx.companyId } });
      try {
        await reverseFinancialPaymentForRefund({ companyId: tx.companyId, paymentId: payment.id, refundAmount: payment.amount, reason: "Refund settled with WaafiPay", waafiRawResponse: returned, inBooking: audit });
      } catch (error) {
        await recordApprovedNotRecorded(
          tx,
          WAAFI_APPROVED_NOT_RECORDED.REFUND_NOT_RECORDED,
          `An administrator settled the refund as returned, and it could not be recorded: ${returnedNotRecorded(error)}`,
        );
        throw error;
      }
    } else {
      await decide(current, { refundClaimedAt: null, rawResponse: { ...purchaseOnly(tx.rawResponse), refundSettled: settled } as Prisma.InputJsonObject });
    }
  }

  // Booked by another path first (WaafiPay's own message, or a payment already there): the decision still has its entry.
  if (!audit.committed) await audit.write(prisma as unknown as Prisma.TransactionClient);
  const open = await prisma.postingFailure.findMany({
    where: { companyId: tx.companyId, sourceType: "WAAFI_PAY_TRANSACTION", sourceId: tx.referenceId, errorName: alarm },
    select: { id: true },
  });
  for (const a of open) {
    await markAlarmSeen({ source: ALARM_SOURCE.POSTING_FAILURE, alarmId: a.id, companyId: tx.companyId, userId: input.by.id });
  }
  const after = await prisma.waafiPayTransaction.findUniqueOrThrow({ where: { id: tx.id }, select: { status: true, financialPaymentId: true } });
  return { referenceId: tx.referenceId, status: after.status, financialPaymentId: after.financialPaymentId };
}
// ----- end round 2 -----

/**
 * R9-26 (a): the rail row holds its Invoice as an opaque id, so the four lookups below no longer
 * load `invoice { id, balance }` with the row. Nothing read it: the one caller (the refund branch
 * of handleWaafiPayHppWebhook) uses the row's `financialPaymentId` and `referenceId` only, and the
 * refund itself reads the Invoice through the Payment (reverseFinancialPaymentForRefund).
 */
async function resolveWaafiRefundTarget(input: {
  companyId: string;
  referenceId?: string;
  transactionId?: string;
  amount?: number;
}) {
  if (input.referenceId) {
    const byReference = await prisma.waafiPayTransaction.findUnique({
      where: { referenceId: input.referenceId },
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
    });
    if (byAmount) return byAmount;
  }

  return null;
}

export async function cancelWaafiPayTransaction(input: {
  companyId: string;
  invoiceId: string;
  referenceId: string;
  /** Set when a Tenant cancels: only their own attempt. */
  tenantId?: string;
}): Promise<{ referenceId: string; status: WaafiPayTransactionStatus }> {
  const tx = await prisma.waafiPayTransaction.findUnique({
    where: { referenceId: input.referenceId },
  });

  if (
    !tx ||
    tx.companyId !== input.companyId ||
    tx.invoiceId !== input.invoiceId ||
    (input.tenantId !== undefined && tx.tenantId !== input.tenantId)
  ) {
    throw new WaafiPayInvoiceError("Payment transaction not found", "NOT_FOUND", 404);
  }

  if (
    tx.status !== WaafiPayTransactionStatus.PENDING &&
    tx.status !== WaafiPayTransactionStatus.PROCESSING
  ) {
    return { referenceId: tx.referenceId, status: tx.status };
  }

  // RC5 (N2, R5-RC5-1): the provider has approved this one, so the money was
  // taken. A cancel would end it with nothing recorded. It is left in flight
  // for reconcile and poll, answered with its status as a settled row is
  // above, and the refusal leaves an append-only row for staff.
  if (storedWaafiApproval(tx.rawResponse)) {
    Logger.warn(`WaafiPay ${tx.referenceId}: approved by the provider and not recorded yet; cancel refused`, {
      companyId: tx.companyId,
    });
    await recordApprovedNotRecorded(
      tx,
      WAAFI_APPROVED_NOT_RECORDED.CANCEL_REFUSED,
      `Cancel refused: WaafiPay approved ${tx.amount} ${tx.currency} for this transaction, and no payment is recorded yet. ` +
        `It is left in flight. ${APPROVED_NOT_RECORDED_INSTRUCTION}`,
    );
    return { referenceId: tx.referenceId, status: tx.status };
  }

  // Round 2: a cancel would end in silence an attempt the payer may have approved, and let the next one charge again.
  if (await isOutcomeUnknown(tx)) {
    await markOutcomeUnknown(tx, "someone tried to cancel it");
    throw outcomeUnknownError(tx);
  }
  // Round 3: nor while WaafiPay has not answered at all (the call is still out). Only its answer makes a cancel safe.
  if (!waafiHasAnswered(tx)) throw notAnsweredYet(tx);

  // RC4: the status the row actually holds (CANCELLED, or whatever settled it first).
  const status = await markWaafiTransactionTerminal(
    tx.id,
    "5306",
    "Payment cancelled — you can start a new attempt",
    tx.rawResponse as WaafiPayResponse | null,
  );

  return {
    referenceId: tx.referenceId,
    status,
  };
}

/**
 * How the transaction that records a WaafiPay payment is re-run on a write conflict. Every payment of a Company writes
 * the same rows in it: the receipt number counter, the WaafiPay account's balance, the ledger accounts. On MongoDB the
 * second of two payments at once is refused at its first such write, at once, and again on each attempt while the
 * first is still open. So it waits between attempts: a doubling, random pause (25 ms, 50 ms, ... at most 400 ms), up
 * to 10 attempts, at most about 2.4 s of pauses in all. On PostgreSQL the second waits for the first's row lock and is
 * refused when the first commits (40001), so one re-run is enough for two at once. The receipt number stays in this
 * transaction (a refused Payment uses none): taken before it, the balance and ledger rows would still be shared. The
 * money was already taken by WaafiPay: giving up here would leave a paid tenant with an error and the payment for
 * staff to finish.
 */
export const FINALIZE_RETRY = { maxAttempts: 10, pause: doublingPause(25, 400) };

export async function finalizeWaafiPayTransaction(
  referenceId: string,
  waafiResponse?: WaafiPayResponse,
  options: {
    /**
     * RC2: true only from the signed HPP webhook, after its amount check
     * (handleWaafiPayHppWebhook). Only then may an approval for a CANCELLED or
     * FAILED transaction record a payment. Every other caller (poll,
     * reconcile, the synchronous purchase answer) leaves such a transaction final, as before M1.
     */
    lateApprovalVerified?: boolean;
    /** Round 3: written in the same database transaction as the payment's books (the settlement's audit entry). */
    inBooking?: InBooking;
  } = {},
): Promise<{
  transactionId: string;
  financialPaymentId?: string;
  status: WaafiPayTransactionStatus;
  alreadyCompleted: boolean;
}> {
  const row = await prisma.waafiPayTransaction.findUnique({
    where: { referenceId },
  });

  if (!row) {
    throw new WaafiPayInvoiceError("Payment transaction not found", "NOT_FOUND", 404);
  }

  // R9-26 (a): the rail row holds its Invoice as an opaque id (ADR-041(g)); pm reads its own
  // Invoice by that id, here, where the row's `include: { invoice: true }` read it before: the
  // whole Invoice, at the same moment as the row. A row whose Invoice is gone carries null and is
  // refused below as INVOICE_NOT_FOUND.
  const tx = { ...row, invoice: await prisma.invoice.findUnique({ where: { id: row.invoiceId } }) };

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
    tx.status === WaafiPayTransactionStatus.CANCELLED ||
    tx.status === WaafiPayTransactionStatus.AMOUNT_REFUSED
  ) {
    // M1: the customer may approve after staff cancelled the attempt or it was
    // auto-failed as stale. A fresh provider answer that says "approved" means the
    // money was taken, so it is recorded; anything else stays terminal as before.
    if (!waafiResponse || !isPaymentSuccessful(waafiResponse)) {
      return {
        transactionId: tx.id,
        status: tx.status,
        alreadyCompleted: false,
      };
    }
    // RC2: but only when the approval came from the signed, amount-checked
    // webhook. Anything else stays final, and leaves a durable row for staff to reconcile.
    // AMOUNT_REFUSED (round 4 Q4-4): the signed webhook has already judged this
    // one, so no path re-opens it, not even the signed webhook (R5-A1-1).
    const refusedForAmount = tx.status === WaafiPayTransactionStatus.AMOUNT_REFUSED;
    if (!options.lateApprovalVerified || refusedForAmount) {
      Logger.warn(
        refusedForAmount
          ? `${WAAFI_LATE_APPROVAL_REFUSED_TAG} ${referenceId}: approved after it was AMOUNT_REFUSED; not recorded`
          : `${WAAFI_LATE_APPROVAL_REFUSED_TAG} ${referenceId}: approved after it was ${tx.status}, not by the signed webhook; not recorded`,
        { companyId: tx.companyId },
      );
      await recordRefusedApproval(
        tx,
        refusedForAmount && options.lateApprovalVerified
          ? WAAFI_APPROVAL_REFUSAL.AMOUNT_MISMATCH
          : WAAFI_APPROVAL_REFUSAL.LATE_APPROVAL_UNVERIFIED,
        refusedForAmount
          ? `Approval for ${tx.amount} ${tx.currency} arrived after the transaction was AMOUNT_REFUSED (an earlier signed approval reported another amount); no payment recorded. Check with WaafiPay what was taken.`
          : `Approval for ${tx.amount} ${tx.currency} arrived after the transaction was ${tx.status}, not by the signed, amount-checked webhook; no payment recorded. Check with WaafiPay whether the money was taken.`,
      );
      return {
        transactionId: tx.id,
        status: tx.status,
        alreadyCompleted: false,
      };
    }
    Logger.warn(`${WAAFI_LATE_APPROVAL_TAG} approved after it was ${tx.status}; recording the payment`, {
      referenceId,
      companyId: tx.companyId,
    });
  }

  const response = waafiResponse ?? (tx.rawResponse as WaafiPayResponse | null);
  const responseCode = response?.responseCode ?? tx.responseCode ?? "";

  if (!isPaymentSuccessful(response ?? { responseCode, params: {} })) {
    const failedStatus =
      resolveFailedWaafiStatus(responseCode) === "CANCELLED"
        ? WaafiPayTransactionStatus.CANCELLED
        : WaafiPayTransactionStatus.FAILED;

    // RC4: only while still in flight. A refusal that landed after the read
    // above wins, and a row that is no longer in flight keeps its status.
    const written = await writeIfStillInFlight(tx.id, {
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
    });

    return {
      transactionId: tx.id,
      status: written.status,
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

  const [paymentMethod, accountId] = await Promise.all([
    getOrCreateWaafiPayPaymentMethod(tx.companyId),
    resolveWaafiPayAccountId(tx.companyId),
  ]);

  // Round 3: an answer an administrator settled carries its audit entry into the booking's own transaction.
  const inBooking = options.inBooking ?? settledBooking(tx, response);
  const paidAt = new Date();
  const completedFields = {
    status: WaafiPayTransactionStatus.COMPLETED,
    responseCode: responseCode || "2001",
    responseMsg: response?.responseMsg ?? "Payment successful",
    waafiRequestId:
      extractWaafiTransactionId(response) ??
      (response?.params?.requestId ? String(response.params.requestId) : tx.waafiRequestId),
    rawResponse: response ? (response as unknown as Prisma.InputJsonValue) : tx.rawResponse ?? undefined,
    completedAt: new Date(),
  };

  // M1: one database transaction checks for the gateway payment, saves it with
  // its cash and books, AND marks the WaafiPayTransaction COMPLETED. Two
  // finalizes at once (webhook, poll, reconcile, synchronous success) therefore
  // write the same WaafiPayTransaction row: MongoDB aborts one with a write
  // conflict, withCashAndBankTransaction re-runs it, and the re-run finds the
  // payment the first one saved. The partial unique index
  // FinancialPayment_companyId_gatewayReference_key (scripts/indexes-up.ts)
  // refuses a second payment for the same reference regardless.
  type Outcome = {
    paymentId: string;
    created: boolean;
    invoiceAfter: Parameters<typeof afterPaymentCommitted>[0];
    /** Q4-4: the signed webhook refused it for its amount after the read above. */
    amountRefused?: true;
    /** What the Invoice still owed when the money landed on it (0 once cancelled). */
    outstanding: number;
  };
  let outcome: Outcome;
  try {
    outcome = await withCashAndBankTransaction(async (db): Promise<Outcome> => {
      // Q4-4: an amount refusal that lands between the read above and this
      // transaction still wins. This transaction writes the same
      // WaafiPayTransaction row, so a concurrent refusal aborts it on the write
      // conflict and the re-run reads AMOUNT_REFUSED here.
      const current = await db.waafiPayTransaction.findUnique({ where: { id: tx.id }, select: { status: true } });
      if (current?.status === WaafiPayTransactionStatus.AMOUNT_REFUSED) {
        return { paymentId: "", created: false, invoiceAfter: null, amountRefused: true, outstanding: 0 };
      }
      const existing = await db.financialPayment.findFirst({
        where: { companyId: tx.companyId, gatewayReference: referenceId, isDeleted: false },
        select: { id: true },
      });
      if (existing) {
        await db.waafiPayTransaction.update({
          where: { id: tx.id },
          data: { status: WaafiPayTransactionStatus.COMPLETED, financialPaymentId: existing.id, completedAt: new Date() },
        });
        await inBooking?.write(db);
        return { paymentId: existing.id, created: false, invoiceAfter: null, outstanding: 0 };
      }

      // What is owed is read here, in the transaction that records the money: a cancel, an edit or another
      // Payment may have landed since the read above, and what this takes beyond it is what staff must settle.
      const owed = (await db.invoice.findFirst({ where: { id: invoice.id, companyId: tx.companyId } })) ?? invoice;
      const outstanding = owed.status === "CANCELLED" ? 0 : owed.balance;
      const paymentStatus = resolvePaymentStatus(tx.amount, outstanding);
      // Online payments take the default split (deposit → rent → utilities).
      const allocation = await resolveNewPaymentAllocation({
        companyId: tx.companyId,
        invoice: owed,
        amount: tx.amount,
        // The money has already been taken; never reject it here.
        allowOverpayment: true,
        db,
      });

      // M2: the receipt number is taken in the Payment's transaction.
      const receiptNumber = await generateReceiptNumber(tx.companyId, db);
      const created = await db.financialPayment.create({
        data: {
          companyId: tx.companyId,
          invoiceId: tx.invoiceId,
          tenantId: tx.tenantId,
          unitId: invoice.unitId,
          leaseId: invoice.leaseId,
          amount: tx.amount,
          billedAmount: owed.totalAmount,
          ...chargesToPaymentFields(allocation),
          paymentMethodId: paymentMethod.id,
          accountId,
          paymentMonth: calendarMonthKey(invoice.periodStartDate, await companyTimeZone(db, tx.companyId)),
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

      await db.waafiPayTransaction.update({
        where: { id: tx.id },
        data: { ...completedFields, financialPaymentId: created.id },
      });
      await inBooking?.write(db);
      return { paymentId: created.id, created: true, invoiceAfter: books.invoice, outstanding };
    }, FINALIZE_RETRY);
    if (inBooking && !outcome.amountRefused) inBooking.committed = true;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Another finalize saved this reference's payment first: use it.
    const winner = await prisma.financialPayment.findFirst({
      where: { companyId: tx.companyId, gatewayReference: referenceId, isDeleted: false },
      select: { id: true },
    });
    if (!winner) throw err;
    await prisma.waafiPayTransaction.update({
      where: { id: tx.id },
      data: { status: WaafiPayTransactionStatus.COMPLETED, financialPaymentId: winner.id, completedAt: new Date() },
    });
    outcome = { paymentId: winner.id, created: false, invoiceAfter: null, outstanding: 0 };
  }

  if (outcome.amountRefused) {
    Logger.warn(`${WAAFI_LATE_APPROVAL_REFUSED_TAG} ${referenceId}: refused for its amount while being finalized; not recorded`, {
      companyId: tx.companyId,
    });
    await recordRefusedApproval(
      tx,
      options.lateApprovalVerified ? WAAFI_APPROVAL_REFUSAL.AMOUNT_MISMATCH : WAAFI_APPROVAL_REFUSAL.LATE_APPROVAL_UNVERIFIED,
      `Approval for ${tx.amount} ${tx.currency} arrived as the signed webhook refused the transaction for its amount (AMOUNT_REFUSED); no payment recorded. Check with WaafiPay what was taken.`,
    );
    return {
      transactionId: tx.id,
      status: WaafiPayTransactionStatus.AMOUNT_REFUSED,
      alreadyCompleted: false,
    };
  }

  if (!outcome.created) {
    return {
      transactionId: tx.id,
      financialPaymentId: outcome.paymentId,
      status: WaafiPayTransactionStatus.COMPLETED,
      alreadyCompleted: true,
    };
  }
  const { outstanding } = outcome;
  if (tx.amount > outstanding + WAAFI_OVERPAY_TOLERANCE) {
    // M1: the money is already taken, so it is still recorded (the excess on
    // rent, as before), but never silently: staff settle the excess (RC5, N1:
    // outside the system, never by the in-system refund until Phase 1).
    Logger.error(
      `${WAAFI_OVERPAYMENT_TAG} ${referenceId}: ${tx.amount.toFixed(2)} taken for ${invoice.invoiceNumber}, which owes ${outstanding.toFixed(2)}; settle the excess outside the system`,
    );
    // Q4-5: only the finalize that created the payment writes the row, after
    // its commit, so a re-delivered or racing finalize adds none.
    await recordOverpayment(tx, { invoiceNumber: invoice.invoiceNumber, amount: tx.amount, outstanding });
  }
  await afterPaymentCommitted(outcome.invoiceAfter);
  const payment = { id: outcome.paymentId };

  Logger.info(`WaafiPay payment finalized: ${referenceId} → ${payment.id}`);

  return {
    transactionId: tx.id,
    financialPaymentId: payment.id,
    status: WaafiPayTransactionStatus.COMPLETED,
    alreadyCompleted: false,
  };
}

// ----- brief 9 B1 -----
/**
 * Ledger re-review N3: the refusal finalize would give (books' assertInvoiceRentGoesToLiveOwner,
 * D1's standing check), asked before the provider is called. An Invoice with no rent on it is not
 * checked, as at finalize (the check guards the rent share). With no handover after the Invoice's
 * period, nothing is refused: today's behaviour.
 */
async function refuseInvoicePeriodBeforeHandover(invoice: {
  companyId: string;
  unitId: string;
  periodStartDate: Date;
  invoiceNumber: string;
  rentAmount: number | null;
}): Promise<void> {
  if (!((invoice.rentAmount ?? 0) > 0)) return;
  try {
    await assertInvoiceRentGoesToLiveOwner(prisma, invoice.companyId, invoice);
  } catch (err) {
    if (!(err instanceof JournalRuleError)) throw err;
    throw new WaafiPayInvoiceError(err.message, "PERIOD_BEFORE_HANDOVER", 409);
  }
}
// ----- end brief 9 B1 -----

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

  // A typed amount is in cents, or refused before anything is read or written: the routes' schema refuses it 400
  // first (strictMoneyAround); this is the service's own check, for a caller that passes no route. Never rounded:
  // 499.995 would otherwise be asked as 499.99 against a balance it claims to settle.
  if (input.amount != null && !(Number.isFinite(input.amount) && toCents(input.amount) / 100 === input.amount)) {
    throw new WaafiPayInvoiceError("The amount must be a number with at most two decimals", "INVALID_AMOUNT", 400);
  }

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

  // In cents: a balance stored with a float tail (1e-13) owes nothing.
  if (toCents(invoice.balance) <= 0) {
    throw new WaafiPayInvoiceError("Invoice has no outstanding balance", "NO_BALANCE");
  }

  // ----- brief 9 B1 -----
  // Ledger re-review N3: rent on an Invoice for a period before the Unit was sold is refused by
  // recordPaymentInBooks at finalize (D1's standing check), which is AFTER the customer's money was
  // taken: captured, not recorded, RC5 alarm. The same refusal runs here, before anything is written
  // and before the provider is called, so the charge is never started.
  await refuseInvoicePeriodBeforeHandover(invoice);
  // ----- end brief 9 B1 -----

  await reconcileInFlightWaafiTransactions(invoiceId);

  // RC6: reconcile may just have recorded a stored approval (the web's "Cancel
  // & try again" retries straight after a cancel RC5 refused). The new charge
  // is sized from the Invoice as it stands now, never from the read above, so
  // the customer is not asked a second time for what they have already paid.
  // Same scope as the read above; same refusals, nothing owed first.
  const amountToAsk = async (): Promise<number> => {
    const current = await prisma.invoice.findFirst({
      where: {
        id: invoiceId,
        companyId,
        tenantId,
        isDeleted: false,
      },
    });

    if (!current) {
      throw new WaafiPayInvoiceError("Invoice not found", "INVOICE_NOT_FOUND", 404);
    }

    if (toCents(current.balance) <= 0) {
      throw new WaafiPayInvoiceError("Invoice has no outstanding balance", "NO_BALANCE");
    }

    if (current.status === "CANCELLED" || current.status === "PAID") {
      throw new WaafiPayInvoiceError(
        "This invoice cannot accept payments",
        "INVOICE_CLOSED",
      );
    }

    const amount = truncateWaafiAmount(
      input.amount != null ? Math.min(input.amount, current.balance) : current.balance,
    );

    if (amount <= 0) {
      throw new WaafiPayInvoiceError("Payment amount must be greater than zero", "INVALID_AMOUNT");
    }
    return amount;
  };
  let payAmount = await amountToAsk();

  const attemptInFlight = () =>
    prisma.waafiPayTransaction.findFirst({
      where: {
        invoiceId,
        status: { in: ["PENDING", "PROCESSING"] },
      },
    });
  const inProgress = (blocking: Awaited<ReturnType<typeof attemptInFlight>>) =>
    blocking?.outcomeUnknownAt ? outcomeUnknownError(blocking) : new WaafiPayInvoiceError(
      "A payment is already in progress for this invoice. Wait for the customer to approve, or cancel the pending attempt and try again.",
      "PAYMENT_IN_PROGRESS",
      409,
      blocking
        ? {
            referenceId: blocking.referenceId,
            transactionId: blocking.id,
            status: blocking.status,
            phone: blocking.phone,
            amount: blocking.amount,
            // Round 3: "Cancel & try again" is offered only once WaafiPay has answered.
            cancellable: waafiHasAnswered(blocking),
          }
        : undefined,
    );

  const blocking = await attemptInFlight();
  if (blocking) throw inProgress(blocking);

  const settings = await prisma.companyWaafiPaySettings.findUnique({
    where: { companyId },
  });

  const referenceId = generateWaafiReferenceId(invoiceId);
  const currency = settings?.defaultCurrency ?? "USD";
  const description = `Invoice ${invoice.invoiceNumber}`;

  const normalizedPhone = normalizeWaafiPhoneNumber(phone);

  // THE CLAIM. The database holds at most one attempt in flight per Invoice (one_waafi_attempt_per_invoice), so of
  // two requests that both passed the look above, one is refused here, before WaafiPay is called. (Within one
  // millisecond their references collide too; that is the same refusal.)
  const tx = await prisma.waafiPayTransaction
    .create({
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
    })
    .catch(async (err: unknown) => {
      if (!isUniqueViolation(err)) throw err;
      throw inProgress(await attemptInFlight());
    });

  // An attempt that ended between the look at the Invoice and the claim may have paid it. From here on no other can.
  try {
    const stillOwed = await amountToAsk();
    if (stillOwed !== payAmount) {
      await prisma.waafiPayTransaction.update({ where: { id: tx.id }, data: { amount: stillOwed } });
      payAmount = stillOwed;
    }
  } catch (error) {
    await writeIfStillInFlight(tx.id, {
      status: WaafiPayTransactionStatus.FAILED,
      responseMsg: error instanceof Error ? error.message : String(error),
      completedAt: new Date(),
    });
    throw error;
  }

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
    if (error instanceof WaafiOutcomeUnknown) {
      // Not failed: the payer may still approve. The attempt keeps its claim and stays in the way of a new one, and
      // staff are told at once. Also when someone cancelled it while WaafiPay was being asked: nothing came back.
      const waiting = await writeIfStillInFlight(tx.id, {
        status: WaafiPayTransactionStatus.PENDING,
        responseMsg: WAAFI_OUTCOME_UNKNOWN_MESSAGE,
        outcomeUnknownAt: new Date(),
      });
      const ended = waiting.written ? null : await prisma.waafiPayTransaction.findUnique({ where: { id: tx.id }, select: { rawResponse: true } });
      if (waiting.written || (ENDED_WITHOUT_PAYMENT.includes(waiting.status) && !ended?.rawResponse)) {
        await recordApprovedNotRecorded(
          tx,
          WAAFI_APPROVED_NOT_RECORDED.OUTCOME_UNKNOWN,
          `WaafiPay was asked for ${payAmount} ${currency} and its answer is not known: ${error.message}. ${OUTCOME_UNKNOWN_INSTRUCTION}`,
        );
      }
      return storedPurchaseResult(referenceId, tx.id, waiting.status);
    }

    const message =
      error instanceof Error ? error.message : "Failed to initiate payment";

    // RC4: the provider may have answered the webhook before this call failed.
    await writeIfStillInFlight(tx.id, {
      status: WaafiPayTransactionStatus.FAILED,
      responseMsg: message,
      completedAt: new Date(),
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

  // RC4 (ledger condition 1): the signed webhook can arrive while this call is
  // still waiting for its answer. Written unconditionally, the answer would put
  // an AMOUNT_REFUSED transaction back in flight (re-opening the Q4-4 bypass)
  // or mark it COMPLETED. So it is written only while the row is still in flight.
  // F-W2: an approval is stored as PROCESSING. Only finalize writes COMPLETED,
  // in the same transaction that records the payment, so a recording that
  // throws leaves the row in flight (reconcile and poll retry it), never
  // COMPLETED without a payment.
  const written = await writeIfStillInFlight(tx.id, {
    status:
      mappedStatus === WaafiPayTransactionStatus.COMPLETED
        ? WaafiPayTransactionStatus.PROCESSING
        : mappedStatus,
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
  });

  if (!written.written) {
    // Settled first by another path. An approval here is refused by finalize's
    // terminal guard like any unsigned late approval, and leaves its row.
    if (isPaymentSuccessful(waafiResponse)) {
      await finalizeWaafiApprovalOrAlarm(tx, waafiResponse, "the synchronous pay call");
    }
    return storedPurchaseResult(referenceId, tx.id, written.status);
  }

  if (isPaymentSuccessful(waafiResponse)) {
    // RC5 (N2): if this throws, the row stays PROCESSING with the approval and the alarm row is written.
    const finalized = await finalizeWaafiApprovalOrAlarm(tx, waafiResponse, "the synchronous pay call");
    if (finalized.status !== WaafiPayTransactionStatus.COMPLETED) {
      // RC4 (condition 3a): not recorded, so not answered with the provider's "approved".
      return storedPurchaseResult(referenceId, tx.id, finalized.status);
    }
    return {
      referenceId,
      transactionId: tx.id,
      // RC4: what finalize recorded (COMPLETED unless a refusal won the race).
      status: finalized.status,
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

/**
 * RC4: the synchronous pay call's answer when the transaction did not end as
 * the purchase answer said (another path settled it first, or recording was
 * refused): the stored row, presented like the status endpoint. responseCode
 * stays a string here, as it always has been in this response ("" for none).
 */
async function storedPurchaseResult(
  referenceId: string,
  transactionId: string,
  fallbackStatus: WaafiPayTransactionStatus,
) {
  const current = await prisma.waafiPayTransaction.findUnique({ where: { id: transactionId } });
  const shown = current ? presentWaafiTransactionForClient(current) : null;
  return {
    referenceId,
    transactionId,
    status: shown?.status ?? fallbackStatus,
    responseCode: shown?.responseCode ?? "",
    responseMsg: shown?.responseMsg ?? "",
    financialPaymentId: shown?.financialPaymentId ?? undefined,
    outcomeUnknown: !!current?.outcomeUnknownAt,
  };
}

/**
 * The status endpoints (admin and tenant `waafi-status`), which the web's pay
 * dialog polls. RC4: whatever the path below, the answer is presented by
 * presentWaafiTransactionForClient, so a transaction that isn't COMPLETED is
 * never returned as paid.
 */
export async function getWaafiPayTransactionStatus(referenceId: string) {
  const tx = await readWaafiPayTransactionStatus(referenceId);
  return tx ? presentWaafiTransactionForClient(tx) : null;
}

/**
 * R9-26 (a): a rail transaction with the six Invoice fields the status endpoints return under
 * `invoice`. The row holds its Invoice as an opaque id (ADR-041(g)), so pm reads its own Invoice by
 * that id instead of through a relation on the books' row. Same keys and values as the
 * `include: { invoice: { select } }` it replaces (ADR-018); `invoice` is null only for a row whose
 * Invoice no longer exists.
 */
async function readWaafiTransactionWithInvoice(referenceId: string) {
  const tx = await prisma.waafiPayTransaction.findUnique({
    where: { referenceId },
  });
  if (!tx) return null;
  const invoice = await prisma.invoice.findUnique({
    where: { id: tx.invoiceId },
    select: {
      id: true,
      invoiceNumber: true,
      balance: true,
      status: true,
      totalAmount: true,
      paidAmount: true,
    },
  });
  return { ...tx, invoice };
}

async function readWaafiPayTransactionStatus(referenceId: string) {
  const tx = await readWaafiTransactionWithInvoice(referenceId);

  if (!tx) return null;

  if (
    tx.status === WaafiPayTransactionStatus.PROCESSING ||
    tx.status === WaafiPayTransactionStatus.PENDING
  ) {
    const raw = tx.rawResponse as WaafiPayResponse | null;
    const responseCode = raw?.responseCode ?? tx.responseCode ?? "";
    // RC5 (N2): either stored shape, so the stale branch below never ends an approval.
    const approval = storedWaafiApproval(tx.rawResponse);

    if (approval) {
      const finalized = await finalizeWaafiPayTransaction(referenceId, approval);
      return readWaafiTransactionWithInvoice(referenceId).then((updated) => ({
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
      return readWaafiTransactionWithInvoice(referenceId).then((updated) => ({
        ...updated!,
        status: terminalStatus,
      }));
    }

    if (await isOutcomeUnknown(tx)) {
      await markOutcomeUnknown(tx, "nothing final came back from WaafiPay within every limit");
      return readWaafiTransactionWithInvoice(referenceId).then((updated) => updated!);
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

    // Round 2: an administrator settled this refund; WaafiPay's word agrees, or raises a new alarm.
    const settled = settlementOf(waafiTx.rawResponse, "refund");
    const declined = ["DECLINED", "FAILED"].includes(paymentStatus);
    if (settled?.outcome === WAAFI_SETTLEMENT.RETURNED && declined) await recordContradiction(waafiTx, settled, `the refund was ${paymentStatus}`);
    if (settled?.outcome === WAAFI_SETTLEMENT.NOT_RETURNED && paymentStatus === "APPROVED") await recordContradiction(waafiTx, settled, "the money was returned");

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

      const amountReturned = Math.min(amountToReverse, payment.amount);
      const answer: WaafiPayResponse = {
        responseCode: "2001",
        responseMsg: "Refund approved",
        params: { referenceId: referenceId ?? waafiTx.referenceId, state: "APPROVED", transactionId },
      };
      // A refusal here comes after WaafiPay has returned the money (a utility share paid to its Supplier since the refund
      // was asked for): staff are told, as the two other paths that record a returned refund tell them.
      try {
        await reverseFinancialPaymentForRefund({
          companyId,
          paymentId: payment.id,
          refundAmount: amountReturned,
          reason: "Refund confirmed via WaafiPay webhook",
          waafiRawResponse: answer,
        });
      } catch (error) {
        if (!(error instanceof JournalRuleError)) throw error;
        await keepReturnedAnswer(waafiTx.id, { ...answer, returnedAmount: amountReturned });
        await recordApprovedNotRecorded(
          waafiTx,
          WAAFI_APPROVED_NOT_RECORDED.REFUND_NOT_RECORDED,
          `WaafiPay says it returned this payment, and the refund could not be recorded: ${returnedNotRecorded(error)}`,
        );
        throw error;
      }
    } else if (["DECLINED", "FAILED", "TIMEOUT"].includes(paymentStatus)) {
      // A clear no to a refund whose outcome was unknown: it may be asked for again. Only for the transaction the
      // message names (never one found by its amount), and never while a reversal may still be waiting for its answer.
      const named =
        (referenceId !== undefined && referenceId === waafiTx.referenceId) ||
        (transactionId !== undefined && transactionId === extractWaafiTransactionId(waafiTx.rawResponse));
      if (paymentStatus !== "TIMEOUT" && named) await releaseUnknownRefund(waafiTx.id);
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

  // M1: an approval is believed only for the amount this transaction asked for.
  if (
    isPaymentSuccessful(waafiResponse) &&
    !webhookAmountMatches(
      { amount: tx.amount, currency: tx.currency },
      { amount: payload.payment?.amount, currency: payload.payment?.currency },
    )
  ) {
    Logger.error(
      `${WAAFI_AMOUNT_MISMATCH_TAG} ${referenceId}: the webhook reports ${String(payload.payment?.amount)} ${String(payload.payment?.currency ?? "")}, the transaction is ${tx.amount} ${tx.currency}; no payment recorded`,
      { companyId },
    );
    const refusedFields = {
      rawResponse: { webhook: rawPayload, refused: "AMOUNT_MISMATCH" } as unknown as Prisma.InputJsonValue,
      responseMsg: `Webhook amount ${String(payload.payment?.amount)} does not match ${tx.amount}; not recorded`,
    };
    // Round 4 Q4-4: the refusal is terminal. An in-flight transaction moves to
    // AMOUNT_REFUSED in the same write, never back to PENDING or PROCESSING,
    // so poll, reconcile and stale auto-fail can't reach it. The status
    // condition is in the write itself, so a transaction that completed in the meantime is not relabelled.
    // RC4 (ledger condition 2, R5-A1-5a): the refusal binds whatever the
    // status, so a CANCELLED or FAILED transaction (a staff cancel or the stale
    // auto-fail that came first) also moves to AMOUNT_REFUSED; a later signed
    // approval can then never record it. COMPLETED and REFUNDED are never moved.
    const moved = await prisma.waafiPayTransaction.updateMany({
      where: {
        id: tx.id,
        status: {
          in: [
            WaafiPayTransactionStatus.PENDING,
            WaafiPayTransactionStatus.PROCESSING,
            WaafiPayTransactionStatus.CANCELLED,
            WaafiPayTransactionStatus.FAILED,
          ],
        },
      },
      data: { ...refusedFields, status: WaafiPayTransactionStatus.AMOUNT_REFUSED },
    });
    if (moved.count === 0) {
      // RC4 (ledger R2): a re-delivered refusal refreshes an AMOUNT_REFUSED
      // row's fields, as before. A COMPLETED or REFUNDED transaction keeps its
      // stored provider answer and message: they are the evidence of a real
      // payment (the refund lookup matches on them). The refusal row below
      // is the record of this refusal.
      await prisma.waafiPayTransaction.updateMany({
        where: { id: tx.id, status: WaafiPayTransactionStatus.AMOUNT_REFUSED },
        data: refusedFields,
      });
    }
    // Condition 4: the permanent, append-only record of the refusal.
    await recordRefusedApproval(
      tx,
      WAAFI_APPROVAL_REFUSAL.AMOUNT_MISMATCH,
      `Approval webhook reports ${String(payload.payment?.amount)} ${String(payload.payment?.currency ?? "")}, the transaction is ${tx.amount} ${tx.currency}; no payment recorded. Check with WaafiPay what was taken.`,
    );
    return { handled: false, referenceId };
  }

  // Round 2: an administrator settled this payment. WaafiPay's word that agrees changes nothing; one that does not
  // raises a new alarm, and an approval is still recorded (once, below), because the money was taken.
  const settled = settlementOf(tx.rawResponse, "payment");
  if (settled) {
    const approved = isPaymentSuccessful(waafiResponse);
    if (approved !== (settled.outcome === WAAFI_SETTLEMENT.TAKEN)) {
      await recordContradiction(tx, settled, approved ? "the money was taken" : `it was not (${paymentStatus})`);
      if (!approved) return { handled: true, referenceId };
    } else if (!IN_FLIGHT_STATUSES.includes(tx.status)) {
      // Round 3: WaafiPay confirms what the administrator settled. From now on the payment is the gateway's, and is
      // refunded, never cancelled (cancelPaymentRecord).
      await prisma.waafiPayTransaction.update({
        where: { id: tx.id },
        data: { rawResponse: { ...(tx.rawResponse as Prisma.JsonObject), gatewayConfirmed: rawPayload } as unknown as Prisma.InputJsonValue, outcomeUnknownAt: null },
      });
      return { handled: true, referenceId };
    }
  }

  await prisma.waafiPayTransaction.update({
    where: { id: tx.id },
    data: {
      rawResponse: {
        webhook: rawPayload,
        mapped: waafiResponse,
        ...(settled ? { settled } : {}),
      } as unknown as Prisma.InputJsonValue,
      // WaafiPay's own signed word: the outcome is known now.
      outcomeUnknownAt: null,
      responseCode: waafiResponse.responseCode || tx.responseCode,
      responseMsg: waafiResponse.responseMsg || tx.responseMsg,
      waafiRequestId: payload.payment?.transaction_id
        ? String(payload.payment.transaction_id)
        : tx.waafiRequestId,
    },
  });

  try {
    // Signed (verified by the controller) and amount-checked (above): the one
    // path on which an approval after a cancel or auto-fail is recorded (RC2).
    // RC5 (N2): an approval whose finalize throws leaves the WAAFI_APPROVED_NOT_RECORDED row.
    await finalizeWaafiApprovalOrAlarm(tx, waafiResponse, "the signed webhook", { lateApprovalVerified: true });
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
