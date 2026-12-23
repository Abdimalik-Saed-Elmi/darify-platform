import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";

/**
 * The M4 alarm (Tier 2, ADR-034; backend-money #24-25).
 *
 * Some paths post to the books in a step that may fail without failing the
 * user's request: an Invoice is created first and posted afterwards
 * (`syncInvoiceBooksNow`), the catch-up posts one record at a time, the
 * Supplier-utility re-post goes Invoice by Invoice, and WaafiPay reconcile
 * finalizes in the background. Posting itself is not rebuilt here. What
 * changes is that such a failure is never silent again:
 *
 *  1. an error log line that starts with the fixed, searchable tag
 *     `[BOOKS_POSTING_FAILED]`, and
 *  2. a durable `PostingFailure` row (area: books) the operator can query.
 *
 * Raising the alarm never throws: the caller behaves exactly as before.
 * If the row itself cannot be written, a second tagged line says so.
 */

export const POSTING_FAILURE_TAG = "[BOOKS_POSTING_FAILED]";

/** Where the failure was caught and swallowed. */
export const POSTING_FAILURE_OPERATION = {
  /** `syncInvoiceBooksNow`: Invoice create / edit / bulk / auto / recompute. */
  INVOICE_SYNC: "INVOICE_SYNC",
  /** One record in a books catch-up run (manual or background). */
  CATCH_UP: "CATCH_UP",
  /** The background catch-up job stopped as a whole. */
  CATCH_UP_BACKGROUND: "CATCH_UP_BACKGROUND",
  /** One Invoice in the Supplier-utility re-post. */
  SUPPLIER_UTILITY_REPOST: "SUPPLIER_UTILITY_REPOST",
  /** WaafiPay reconcile: an approved transaction could not be finalized (payment + books). */
  WAAFI_RECONCILE_FINALIZE: "WAAFI_RECONCILE_FINALIZE",
  /**
   * WaafiPay: the provider side says approved, but no payment was recorded on
   * purpose (release condition 4): an approval whose amount or currency does not
   * match (errorName AMOUNT_MISMATCH), or one that arrived after the transaction
   * was CANCELLED or FAILED on a path that is not the signed, amount-checked
   * webhook (errorName LATE_APPROVAL_UNVERIFIED). Money may have been taken, so
   * staff reconcile it with the provider. sourceId is the WaafiPay referenceId.
   */
  WAAFI_APPROVAL_REFUSED: "WAAFI_APPROVAL_REFUSED",
  /**
   * WaafiPay: a payment WAS recorded, but the provider took more than the
   * Invoice owed (round 4 Q4-5). The excess still goes on rent, as before, so
   * the Owner is credited money that is really the tenant's: staff settle it
   * outside the system or hold it as credit, never by the in-system WaafiPay
   * refund until Phase 1 (known-bugs row 11; RC5, ledger N1). errorName
   * OVERPAYMENT; sourceId is the WaafiPay referenceId.
   */
  WAAFI_OVERPAYMENT: "WAAFI_OVERPAYMENT",
  /**
   * WaafiPay: the provider approved (money was taken) and the payment was NOT
   * recorded, by accident rather than on purpose (ledger condition N2, RC5).
   * errorName FINALIZE_FAILED: the synchronous pay call's, the signed webhook's
   * or the legacy callback's finalize threw after the approval; the transaction
   * stays in flight with the approval stored, for reconcile and poll to retry.
   * errorName CANCEL_REFUSED: someone tried to cancel such a transaction; it was
   * left in flight (R5-RC5-1). sourceId is the WaafiPay referenceId. The
   * system retries an in-flight one (reconcile and poll); staff never record it
   * by hand, and follow the runbook's T4 procedure (R-RC5-2).
   */
  WAAFI_APPROVED_NOT_RECORDED: "WAAFI_APPROVED_NOT_RECORDED",
  /**
   * An association's three-way reconciliation (ADR-001 / ADR-045 control 4,
   * brief 8 section E) found bank != fund - owners, or the books' levies
   * receivable / owner credit disagreeing with the owners' register, by any
   * amount down to one cent. sourceType ASSOC_RECONCILIATION; sourceId is the
   * AssocReconciliation row, which holds every side and each failed check.
   */
  ASSOC_RECONCILIATION_MISMATCH: "ASSOC_RECONCILIATION_MISMATCH",
  // ----- brief 9 AS (A1 C-4, C-9) -----
  /**
   * An association's levy run could not be completed, or completed without issuing its plan
   * (a Levy missing, Σ Levies + exclusions != the budget, or a Levy with no active ASSOC_LEVY
   * entry). The run stays ISSUING (half billed) until a call resumes it. sourceType
   * ASSOC_LEVY_RUN; sourceId is the LevyRun.
   */
  ASSOC_LEVY_RUN_INCOMPLETE: "ASSOC_LEVY_RUN_INCOMPLETE",
  // ----- end brief 9 AS -----
  // ----- brief 11 S11 (round 7, R7-SA-4) -----
  /**
   * A sales deposit was corrected DOWN by more than its Cash & Bank Account could cover, with the
   * shortfall acknowledged on the DealEvent (the recorded cash never existed, so refusing would keep
   * books that are already wrong). The Account is short and must be reconciled. Written in the
   * correction's own transaction with `writePostingFailure` (ledger D6: a failed write aborts the
   * correction too). errorName ACCOUNT_SHORT; sourceType SALES_DEPOSIT_CORRECTION; sourceId is the
   * Deal.
   */
  SALES_DEPOSIT_SHORTFALL_ACKNOWLEDGED: "SALES_DEPOSIT_SHORTFALL_ACKNOWLEDGED",
  // ----- end brief 11 S11 -----
  // ----- brief 19 (ledger review F3) -----
  /**
   * The start of a Building's Property Management period was moved LATER, and after the change had
   * committed a document was found standing on a day it closed: an Owner Invoice, an owner-charged
   * Expense or a Supply usage raised at the same moment (those writers claim nothing the change
   * writes). The document is now for a day outside Property Management and must be cancelled or
   * reversed by staff. errorName DOCUMENTS_STRANDED (the message names them), or RECHECK_FAILED when
   * the read after the commit could not be made; sourceType PM_BUILDING_ATTACHMENT; sourceId is the
   * period row.
   */
  PM_START_CHANGE_STRANDED_DOCUMENTS: "PM_START_CHANGE_STRANDED_DOCUMENTS",
  // ----- end brief 19 -----
  /**
   * Phase 4 (the owner, 15 November 2026): a scheduled job failed, or finished and handed back
   * errors, for a run that belongs to ONE company. sourceType SCHEDULED_JOB; sourceId is the job's
   * name. A platform-wide run has no single company and raises the platform alarm instead
   * (src/services/jobs/job-alarm.ts).
   */
  SCHEDULED_JOB: "SCHEDULED_JOB",
  /**
   * The automatic invoicing run left a lease's period unbilled because Invoices of the lease's tenant on its Unit
   * that name no Lease (made by hand) already bill rent on some of its days, for less in all than the lease's rent of
   * the period. Staff decide whether the rest is owed. errorName PART_PERIOD_BILLED; sourceType LEASE; sourceId is
   * `<leaseId>:<first day of the period>`, raised once per lease and period (`raisePostingFailureOnce`).
   */
  RENT_PERIOD_PART_BILLED: "RENT_PERIOD_PART_BILLED",
} as const;
export type PostingFailureOperation = (typeof POSTING_FAILURE_OPERATION)[keyof typeof POSTING_FAILURE_OPERATION];

type AlarmDb = Pick<Prisma.TransactionClient, "postingFailure">;

export type PostingFailureInput = {
  companyId: string;
  operation: PostingFailureOperation;
  sourceType: string;
  sourceId?: string | null;
  error: unknown;
  /**
   * Where to write the row. Never the failed transaction's `tx` (it rolled back):
   * the caller's plain client, or the global client by default.
   */
  db?: AlarmDb;
};

const errorParts = (error: unknown) =>
  error instanceof Error
    ? { errorName: error.name || "Error", errorMessage: error.message }
    : { errorName: typeof error, errorMessage: String(error) };

const whereOf = (input: Omit<PostingFailureInput, "db">) => `company=${input.companyId} operation=${input.operation} source=${input.sourceType}:${input.sourceId ?? "-"}`;

/** The tagged `[BOOKS_POSTING_FAILED]` line, on its own. */
export function logPostingFailure(input: Omit<PostingFailureInput, "db">): void {
  const { errorName, errorMessage } = errorParts(input.error);
  logger.error(`${POSTING_FAILURE_TAG} ${whereOf(input)} error=${errorName}: ${errorMessage}`, input.error);
}

/**
 * brief 11 S11 (ledger review D6): the alarm row written INSIDE the caller's own transaction, for
 * an alarm that belongs with a write that commits (R7-SA-4's acknowledged shortfall). Unlike
 * `raisePostingFailure` it THROWS when the row cannot be written, so the caller's transaction
 * aborts: the record and its alarm commit together or not at all. It logs nothing, because the
 * transaction may still roll back and the tagged line is for what exists; the caller logs with
 * `logPostingFailure` once the transaction has committed.
 */
export async function writePostingFailure(tx: AlarmDb, input: Omit<PostingFailureInput, "db">): Promise<{ id: string }> {
  const { errorName, errorMessage } = errorParts(input.error);
  return tx.postingFailure.create({
    data: {
      companyId: input.companyId,
      operation: input.operation,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      errorName,
      errorMessage,
    },
    select: { id: true },
  });
}

/** Log the tagged alarm line and record the failure. Never throws. */
export async function raisePostingFailure(input: PostingFailureInput): Promise<void> {
  logPostingFailure(input);
  try {
    await writePostingFailure(input.db ?? (prisma as unknown as AlarmDb), input);
  } catch (recordError) {
    const message = recordError instanceof Error ? recordError.message : String(recordError);
    logger.error(`${POSTING_FAILURE_TAG} NOT RECORDED (the alarm row could not be written: ${message}) ${whereOf(input)}`);
  }
}

/**
 * The alarm raised once for `key`, its Company and its operation. The row's id is made from those three, so a second
 * writer, at the same moment or later, is refused by the primary key on both engines and writes nothing. Logs the
 * tagged line only for the row it wrote. Never throws. True when this call wrote the row.
 */
export async function raisePostingFailureOnce(input: PostingFailureInput & { key: string }): Promise<boolean> {
  // 24 hex digits: a MongoDB ObjectId, and a plain text id on PostgreSQL.
  const id = createHash("sha256").update(`${input.companyId}\u0000${input.operation}\u0000${input.key}`).digest("hex").slice(0, 24);
  const { errorName, errorMessage } = errorParts(input.error);
  try {
    await (input.db ?? (prisma as unknown as AlarmDb)).postingFailure.create({
      data: { id, companyId: input.companyId, operation: input.operation, sourceType: input.sourceType, sourceId: input.sourceId ?? null, errorName, errorMessage },
      select: { id: true },
    });
  } catch (recordError) {
    if ((recordError as { code?: unknown } | null)?.code === "P2002") return false;
    const message = recordError instanceof Error ? recordError.message : String(recordError);
    logger.error(`${POSTING_FAILURE_TAG} NOT RECORDED (the alarm row could not be written: ${message}) ${whereOf(input)}`);
    return false;
  }
  logPostingFailure(input);
  return true;
}
