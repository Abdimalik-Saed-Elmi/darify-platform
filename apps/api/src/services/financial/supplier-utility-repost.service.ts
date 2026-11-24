import { OwnerLedgerType, type Invoice, type Prisma } from "@prisma/client";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import {
  allocatePaymentsChronologically,
  emptyCharges,
  invoiceChargeAmounts,
  storedPaymentCharges,
} from "@/services/financial/charges";
import { collectionOf } from "@/services/owner-ledger.service";
import logger from "@/utils/logger";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import { syncJournalEntry } from "@/services/books/books.service";
import { utilitySubledger } from "@/services/books/ports/subledger-port";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planInvoiceJournal, planPaymentJournal } from "@/services/books/rent-posting-plans";
import { holdingDepositAccountFor, holdingDepositPaymentIds, invoiceOwnerForPosting, invoicePostedRentSide, PAYMENT_OWNER_LEDGER_REFERENCE, paymentMemo } from "./rent-postings.service";
import { invoiceSupplierSharesFor, paymentSupplierCollectionsFor } from "./supplier-utility.service";
import type { SupplierShare } from "@/services/books/supplier-utility-rules";
import { stampSupplierUtilityVersion, supplierUtilityRepostDue } from "@/services/books/supplier-utility-version";
// Ruling D (the owner, 14 November 2026): two processes may not re-post one Company at once.
import { BooksRepostConflict, claimBooksRepost, ensureBooksRepostGuard } from "@/services/books/repost-guard";
import { isRetryableWriteConflict } from "@/services/financial/cash-and-bank-rules";

/**
 * Re-post Invoices (and their Payments) that carry a Supplier's utility share
 * so their entries hold it for the Supplier (ADR-0006). Each changed entry is
 * reversed on its own date and posted again — nothing deleted, every past
 * balance exact. Runs once per Company (BooksSettings.utilitySupplierVersion,
 * `services/books/supplier-utility-version`), and again whenever a Utility
 * Provider's Supplier or buying rate changes. pm's since P2-1 slice 6: the
 * Invoices, Payments and Owner Ledger rows it reads are pm's; the books call
 * it before the catch-up through the catch-up port's `beforeCatchUp`.
 */

type Db = Prisma.TransactionClient;
type Run = <T>(work: (tx: Db) => Promise<T>) => Promise<T>;

const REASON = "Supplier utility share";

/**
 * The stamp, and nothing it can throw reaches the caller (ledger review F6).
 *
 * `repostSupplierUtilities` runs inside the books' catch-up. An unwrapped throw from the stamp
 * would abort all fifty catch-up rounds for the Company and lose the run's own summary — a heavy
 * price for a counter that only says "the one-time re-post is done". A lost claim, or any other
 * fault here, leaves the version unstamped: the re-post stays due and the next sync runs it again,
 * re-posting only the entries that still differ. That is the same outcome the condition below
 * produces, reached a different way.
 */
async function stampOrLeaveIt(
  run: Run,
  companyId: string,
  settings: { id: string; utilitySupplierVersion: number },
): Promise<boolean> {
  try {
    return await run(async (tx) => {
      // Ruling D: the stamp claims the guard too, so "done" is written by one run at a time. The
      // version condition already refused a second stamp; this makes the whole re-post one shape.
      await claimBooksRepost(tx, companyId);
      return stampSupplierUtilityVersion(tx, settings.id, settings.utilitySupplierVersion);
    });
  } catch (err) {
    logger.info(
      `Supplier utility re-post for ${companyId}: the "done" mark was not written (${
        isRetryableWriteConflict(err) || err instanceof BooksRepostConflict ? "another run held the guard" : "it could not be written"
      }); the re-post stays due and runs again on the next sync`,
    );
    return false;
  }
}

export async function repostSupplierUtilities(
  companyId: string,
  options: { db: Db; run?: Run },
): Promise<{ invoices: number; payments: number; failed: number; contended: number }> {
  const { db } = options;
  const run: Run = options.run ?? ((work) => withCashAndBankTransaction(work));
  const settings = await db.booksSettings.findFirst({ where: { companyId } });
  // S6-F2: the books say whether the re-post is due (the same test as before: a Books Start Date, and a
  // version below the current one) and the books stamp it below; pm writes nothing of BooksSettings.
  if (!settings || !supplierUtilityRepostDue(settings)) {
    return { invoices: 0, payments: 0, failed: 0, contended: 0 };
  }

  // Invoices with a charge from any in-house Utility Provider (a Supplier may have been removed since, too).
  const providers = await utilitySubledger().providers(db, companyId);
  const charges = providers.length
    ? await db.utilityCharge.findMany({
        where: { companyId, isDeleted: false, utilityCompanyId: { in: providers.map((p) => p.id) } },
        select: { invoiceId: true },
      })
    : [];
  const invoiceIds = [...new Set(charges.map((c) => c.invoiceId).filter((x): x is string => !!x))];
  // Ruling D: made sure of once, outside any transaction, so every claim below is an update of an
  // existing document — which is what reliably conflicts.
  //
  // Ledger review F6: this is the only statement between the opening reads and the loop that could
  // throw, and it runs inside the books' catch-up. An unwrapped throw here would abort all fifty
  // catch-up rounds for the Company — every waiting Invoice, Payment, Expense and Owner payout left
  // unposted — because one small document could not be read. So it fails the re-post only: the run
  // ends as "nothing re-posted, nothing stamped, still due", loudly, and the catch-up carries on.
  try {
    await ensureBooksRepostGuard(db, companyId);
  } catch (err) {
    logger.error(`Supplier utility re-post for ${companyId}: the re-post guard could not be made; the re-post is skipped and stays due`, err);
    return { invoices: 0, payments: 0, failed: 0, contended: 0 };
  }
  let invoices = 0;
  let payments = 0;
  let failed = 0;
  /** Invoices another run held the guard for: not re-posted by this run, and not a failure. */
  let contended = 0;

  for (const invoiceId of invoiceIds) {
    try {
      // Ledger review F9: the counters are added up OUT HERE, from what the transaction returns.
      // The runner's own contract is that its work "must do nothing outside tx that cannot be
      // repeated", and `invoices += 1` inside the body counted a rolled-back attempt — a figure the
      // system reports, wrong more often now that a claim raises the retry rate.
      const done = await run(async (tx) => {
        // Ruling D: the first write of the transaction. A second process re-posting this Company
        // conflicts here instead of interleaving with the reverse-and-post below; its runner runs
        // it again on a fresh snapshot, where syncJournalEntry sees this entry and posts nothing.
        await claimBooksRepost(tx, companyId);
        const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, companyId } });
        if (!invoice || invoice.isDeleted || invoice.status === "CANCELLED") return { invoices: 0, payments: 0 };
        const posted = await invoicePostedRentSide(tx, companyId, invoice.id);
        // Brief 9 B1, ledger re-review N4: an Invoice not yet posted takes the Owner of its period
        // across a handover (the same rule as syncInvoiceBooks and the catch-up), not the live Owner.
        const ownerId = posted ? posted.ownerId : await invoiceOwnerForPosting(tx, companyId, invoice);
        const shares = await invoiceSupplierSharesFor(tx, companyId, invoice);
        const result = await syncJournalEntry(tx, {
          companyId,
          date: invoice.invoiceDate,
          source: { type: JOURNAL_SOURCE.INVOICE, id: invoice.id },
          memo: `Invoice ${invoice.invoiceNumber}`,
          lines: planInvoiceJournal({
            charges: invoiceChargeAmounts(invoice),
            ownerId: posted?.side === "COMPANY" ? null : ownerId,
            unitId: invoice.unitId,
            buildingId: invoice.buildingId,
            supplierShares: shares,
          }),
          reverseOnOwnDate: true,
          reason: REASON,
        });
        // Its Payments: the share each one collected moves to Owed to Suppliers.
        const paymentsDone = await repostInvoicePayments(tx, companyId, invoice, { shares, reason: REASON });
        return { invoices: result.status === "POSTED" ? 1 : 0, payments: paymentsDone };
      });
      invoices += done.invoices;
      payments += done.payments;
    } catch (err) {
      // Ledger review F5: a LOST CLAIM IS NOT A POSTING FAILURE. When another run holds this
      // Company's guard, this transaction wrote nothing and the other run is doing the work. The M4
      // alarm means "a books posting failed and nobody was told"; writing one row per Invoice for a
      // contended run would put hundreds of rows that mean nothing on the alarm screen ruling B just
      // built, and a real failure in the batch would be unfindable. So a contention is counted,
      // logged once at info, and suppresses the stamp exactly as a failure does — because this run
      // did not re-post that Invoice, whoever did.
      if (isRetryableWriteConflict(err) || err instanceof BooksRepostConflict) {
        contended += 1;
        logger.info(`Supplier utility re-post: Invoice ${invoiceId} is being re-posted by another run; this run leaves it`);
        continue;
      }
      failed += 1;
      logger.error(`Supplier utility re-post: Invoice ${invoiceId} failed:`, err);
      await raisePostingFailure({
        companyId,
        operation: POSTING_FAILURE_OPERATION.SUPPLIER_UTILITY_REPOST,
        sourceType: JOURNAL_SOURCE.INVOICE,
        sourceId: invoiceId,
        error: err,
        db,
      });
    }
  }

  if (!failed && !contended) {
    // Brief 18 (ledger review P21S7-F3): stamped only if the settings still hold the version read at
    // the top, before anything else was read. A Utility Provider's Supplier or buying rate changed
    // while the Invoices were walked marks the settings stale again; stamping over that mark would
    // leave the Invoices already walked on the old share for good. Refused, the re-post stays due and
    // the next sync runs it again (only the entries that differ are re-posted).
    //
    // Ledger review R4: the stamp runs in a transaction (the same runner as the Invoices above), not
    // on the plain client. Prisma's MongoDB connector may run a conditional updateMany as two steps
    // (find the ids that match, then update those ids), so on the plain client a stale mark landing
    // between the two would still be stamped over. Inside a transaction that mark is a write
    // conflict: the runner runs the stamp again, it reads the new number, and refuses.
    const stamped = await stampOrLeaveIt(run, companyId, settings);
    if (!stamped) {
      logger.info(
        `Supplier utility re-post for ${companyId}: a Utility Provider's Supplier or buying rate changed while it ran, or another run stamped first; not marked done by this run, it runs again on the next sync if still due`,
      );
    }
  }
  return { invoices, payments, failed, contended };
}

/**
 * Re-post every active Payment on an Invoice from the records as they are now
 * (its split, Owner Ledger rows, the Supplier share): an entry that changed is
 * reversed on its own date and posted again. Returns how many were re-posted.
 */
export async function repostInvoicePayments(
  tx: Db,
  companyId: string,
  invoice: Invoice,
  options: { shares?: SupplierShare[]; reason: string },
): Promise<number> {
  const shares = options.shares ?? (await invoiceSupplierSharesFor(tx, companyId, invoice));
  const REASON = options.reason;
  let payments = 0;
      const list = (
        await tx.financialPayment.findMany({
          where: { companyId, invoiceId: invoice.id, isDeleted: false, status: { not: "REFUNDED" } },
        })
      ).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
      const splits = allocatePaymentsChronologically(invoiceChargeAmounts(invoice), list);
      const side = (await invoicePostedRentSide(tx, companyId, invoice.id))?.side;
      // brief 15 C: a transferred holding deposit re-posts from Holding Deposits Held, never as cash.
      const fromHolding = await holdingDepositPaymentIds(tx, companyId, list.map((p) => p.id));
      for (const p of list) {
        const split = splits.get(p.id) ?? storedPaymentCharges(p) ?? emptyCharges();
        const ownerRows = await tx.ownerLedgerTransaction.findMany({
          where: {
            companyId,
            isDeleted: false,
            referenceType: PAYMENT_OWNER_LEDGER_REFERENCE,
            referenceId: p.id,
            type: { in: [OwnerLedgerType.RENT_INCOME, OwnerLedgerType.SERVICE_FEE, OwnerLedgerType.OTHER_FEE] },
          },
        });
        const owner = collectionOf(ownerRows);
        const r = await syncJournalEntry(tx, {
          companyId,
          date: p.paidAt,
          source: { type: JOURNAL_SOURCE.PAYMENT, id: p.id },
          memo: paymentMemo({ ...p, fromHoldingDeposit: fromHolding.has(p.id) }),
          lines: planPaymentJournal({
            amount: p.amount,
            accountId: p.accountId,
            fromSecurityDeposit: p.fromSecurityDeposit,
            holdingDepositAccountId: await holdingDepositAccountFor(tx, companyId, fromHolding.has(p.id)),
            rentShare: split.RENT,
            invoiceRentSide: side ?? (owner ? "OWNER" : "COMPANY"),
            ownerCollection: owner,
            unitId: p.unitId ?? invoice.unitId,
            buildingId: invoice.buildingId,
            supplierCollections: await paymentSupplierCollectionsFor(tx, companyId, {
              invoice,
              paymentId: p.id,
              paidAt: p.paidAt,
              paidNow: split,
              shares,
            }),
          }),
          reverseOnOwnDate: true,
          reason: REASON,
        });
        if (r.status === "POSTED") payments += 1;
      }
  return payments;
}
