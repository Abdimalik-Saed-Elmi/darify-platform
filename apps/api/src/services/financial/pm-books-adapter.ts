import { LeaseStatus, OwnerLedgerType, type FinancialPayment, type Invoice, type Prisma } from "@prisma/client";
import { cashMovementsByReference, cashTransactionsByReference } from "@/services/books/cash-transactions";
import { toCents } from "@/services/books/journal-rules";
import {
  CATCH_UP_SEQUENCE,
  registerCatchUpProvider,
  type CatchUpCandidate,
} from "@/services/books/ports/catch-up-port";
import { registerSourceDescriber, sourceKey, type SourceDescription, type SourceRef } from "@/services/books/ports/source-port";
import {
  registerPmSubledger,
  utilitySubledger,
  type PmSubledger,
  type RentInvoiceForBooks,
  type RentPaymentForBooks,
  type SupplierUtilityCollectionForBooks,
} from "@/services/books/ports/subledger-port";
import { JOURNAL_SOURCE, planExpenseJournal } from "@/services/books/posting-plans";
import {
  planInvoiceJournal,
  planDepositSettlementJournal,
  planRefundKeptJournal,
  planOwnerInvoiceJournal,
  planOwnerInvoicePaymentJournal,
  planOwnerPayoutJournal,
  planOwnerTopUpJournal,
  planPaymentJournal,
  planSecurityDepositRefundJournal,
} from "@/services/books/rent-posting-plans";
import {
  DEPOSIT_SETTLEMENT_REFERENCE,
  PAYMENT_REFUND_KEPT_OWNER_LEDGER_REFERENCE,
  holdingDepositAccountFor,
  holdingDepositPaymentIds,
  invoiceOwnerForPosting,
  invoicePostedRentSide,
  PAYMENT_OWNER_LEDGER_REFERENCE,
  paymentMemo,
} from "./rent-postings.service";
import { invoiceSupplierSharesFor, paymentSupplierCollectionsFor } from "./supplier-utility.service";
import { repostSupplierUtilities } from "./supplier-utility-repost.service";
import { paymentSupplierCollections } from "@/services/books/supplier-utility-rules";
import { findActiveUnitOwnerId, OWNER_CHARGE_EXPENSE_REFERENCE } from "@/services/owner-charge.service";
import { settleSecurityDeposit } from "./deposit-settlement";
import { collectionOf } from "@/services/owner-ledger.service";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import { CASH_AND_BANK_REFERENCE } from "./cash-and-bank-rules";
import {
  allocatePaymentsChronologically,
  emptyCharges,
  invoiceChargeAmounts,
  storedPaymentCharges,
  sumCharges,
  type ChargeAmounts,
} from "./charges";
import { expenseDateOf } from "./expense-money.service";
import { registerPmPaymentRail } from "./waafi-payment-rail";

/**
 * What the pm area tells the books (P2-1 slice 5): the Owner Ledger balances,
 * the open Invoices and Owner Invoices with what was paid on them, the Leases'
 * deposit settlements and Tenant names for the Opening Balances and the health
 * check; the Suppliers' utility share on pm's Invoices; and which Invoices,
 * Payments, Expenses, Owner money, Owner Invoices and their payments are
 * waiting for a Journal Entry. Every read here was a read the books made
 * themselves before the inversion, moved line for line. What is pm's
 * arithmetic (an Invoice's charge heads, a Payment's split across them in paid
 * order) is done here and handed over; the books keep the opening rule and the
 * posting plans.
 */

type Db = Prisma.TransactionClient;

type InvoiceRow = Invoice;
type PaymentRow = FinancialPayment;

const invoiceForBooks = (i: InvoiceRow): RentInvoiceForBooks => ({
  id: i.id,
  invoiceNumber: i.invoiceNumber,
  tenantId: i.tenantId,
  unitId: i.unitId,
  buildingId: i.buildingId ?? null,
  leaseId: i.leaseId ?? null,
  invoiceDate: i.invoiceDate,
  dueDate: i.dueDate,
  charges: invoiceChargeAmounts(i),
});

/**
 * Each Payment's split across its Invoice's charges, in paid order among
 * `payments` (the books allocated exactly these lists, sorted by `paidAt`,
 * before the inversion): the stored split, or rent first for a legacy row. A
 * Payment with no Invoice in `invoices` keeps its stored split, else all rent.
 */
function paymentsForBooks(invoices: InvoiceRow[], payments: PaymentRow[]): RentPaymentForBooks[] {
  const invoiceById = new Map(invoices.map((i) => [i.id, i]));
  const byInvoice = new Map<string, PaymentRow[]>();
  for (const p of payments) if (p.invoiceId) byInvoice.set(p.invoiceId, [...(byInvoice.get(p.invoiceId) ?? []), p]);
  const splits = new Map<string, ChargeAmounts>();
  for (const [invoiceId, list] of byInvoice) {
    const invoice = invoiceById.get(invoiceId);
    if (!invoice) continue;
    const ordered = [...list].sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
    for (const [id, split] of allocatePaymentsChronologically(invoiceChargeAmounts(invoice), ordered)) splits.set(id, split);
  }
  return payments.map((p) => ({
    id: p.id,
    invoiceId: p.invoiceId ?? null,
    leaseId: p.leaseId ?? null,
    amount: p.amount,
    paidAt: p.paidAt,
    receiptNumber: p.receiptNumber,
    fromSecurityDeposit: p.fromSecurityDeposit,
    charges: splits.get(p.id) ?? storedPaymentCharges(p) ?? { ...emptyCharges(), RENT: p.amount },
  }));
}

export const pmSubledger: PmSubledger = {
  async ownerLedgerBalances(db, companyId, before) {
    const rows = await db.ownerLedgerTransaction.findMany({
      where: { companyId, isDeleted: false, ...(before ? { createdAt: { lt: before } } : {}) },
      select: { ownerId: true, type: true, amount: true },
    });
    const cents = new Map<string, number>();
    for (const r of rows) {
      const delta = (isOwnerLedgerCredit(r.type) ? 1 : -1) * toCents(r.amount);
      cents.set(r.ownerId, (cents.get(r.ownerId) ?? 0) + delta);
    }
    return new Map([...cents].map(([k, v]) => [k, v / 100]));
  },
  async unpaidInvoiceBalances(db, companyId) {
    const rows = await db.invoice.findMany({
      where: { companyId, isDeleted: false, status: { not: "CANCELLED" } },
      select: { balance: true },
    });
    return rows.map((r) => r.balance ?? 0);
  },
  async unpaidOwnerInvoiceBalances(db, companyId) {
    const rows = await db.ownerInvoice.findMany({
      where: { companyId, status: { not: "CANCELLED" } },
      select: { balance: true },
    });
    return rows.map((r) => r.balance ?? 0);
  },
  async openInvoices(db, companyId) {
    const invoices = await db.invoice.findMany({ where: { companyId, isDeleted: false, status: { not: "CANCELLED" } } });
    const payments = invoices.length
      ? await db.financialPayment.findMany({
          where: { companyId, isDeleted: false, status: { not: "REFUNDED" }, invoiceId: { in: invoices.map((i) => i.id) } },
        })
      : [];
    return { invoices: invoices.map(invoiceForBooks), payments: paymentsForBooks(invoices, payments) };
  },
  async rentDocumentsAtStart(db, companyId, start) {
    const invoices = await db.invoice.findMany({
      where: { companyId, isDeleted: false, status: { not: "CANCELLED" }, invoiceDate: { lt: start } },
    });
    const rentPayments = await db.financialPayment.findMany({
      where: { companyId, isDeleted: false, status: { not: "REFUNDED" }, paidAt: { lt: start } },
    });
    const laterInvoices = await db.invoice.findMany({
      where: { companyId, isDeleted: false, status: { not: "CANCELLED" }, invoiceDate: { gte: start } },
    });
    return {
      invoicesBefore: invoices.map(invoiceForBooks),
      invoicesOnOrAfter: laterInvoices.map(invoiceForBooks),
      paymentsBefore: paymentsForBooks([...invoices, ...laterInvoices], rentPayments),
    };
  },
  async ownerInvoicesBefore(db, companyId, start) {
    const ownerInvoices = await db.ownerInvoice.findMany({
      where: { companyId, status: { not: "CANCELLED" }, invoiceDate: { lt: start } },
    });
    const ownerInvoicePayments = await db.ownerInvoicePayment.findMany({
      where: { companyId, isCancelled: false, paidAt: { lt: start } },
    });
    return {
      invoices: ownerInvoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        ownerId: inv.ownerId,
        invoiceDate: inv.invoiceDate,
        totalAmount: inv.totalAmount,
      })),
      payments: ownerInvoicePayments.map((p) => ({ ownerInvoiceId: p.ownerInvoiceId, amount: p.amount, paidAt: p.paidAt })),
    };
  },
  async leaseDepositSettlements(db, companyId, leaseIds) {
    const leases = leaseIds.length ? await db.lease.findMany({ where: { companyId, id: { in: leaseIds } } }) : [];
    return leases.map((l) => ({
      id: l.id,
      terminatedAt: l.terminatedAt ?? null,
      moveOutDate: l.moveOutDate ?? null,
      depositDeductionCleaning: l.depositDeductionCleaning ?? null,
      depositDeductionDamages: l.depositDeductionDamages ?? null,
      depositDeductionOther: l.depositDeductionOther ?? null,
      refundDate: l.refundDate ?? null,
      refundAmount: l.refundAmount ?? null,
    }));
  },
  // The Opening Balances' Tenant names (was the books' `namesOf(db, "tenant", ...)`): the display name, or "—".
  async tenantNames(db, tenantIds) {
    const unique = [...new Set(tenantIds.filter(Boolean))];
    if (!unique.length) return new Map<string, string>();
    const rows = await db.tenant.findMany({ where: { id: { in: unique } } });
    return new Map(rows.map((r) => [r.id, String(r.displayName ?? "—")]));
  },
  async tenantContacts(db, tenantIds) {
    if (!tenantIds.length) return new Map();
    const tenants = await db.tenant.findMany({
      where: { id: { in: tenantIds } },
      select: { id: true, displayName: true, contactPhone: true, user: { select: { name: true, phone: true } } },
    });
    return new Map(
      tenants.map((t) => [
        t.id,
        {
          name: t.user?.name?.trim() || t.displayName?.trim() || null,
          phone: t.user?.phone ?? t.contactPhone ?? null,
          contactPhone: t.contactPhone ?? null,
        },
      ]),
    );
  },
  // The Expenses report's category names (was the books' own read of ExpenseCategory, R9-27 (a)): the same
  // where, the same two fields, the rows in the order the database returns them.
  async expenseCategoryNames(db, companyId) {
    const rows = await db.expenseCategory.findMany({ where: { companyId, isDeleted: false }, select: { name: true, ledgerAccountId: true } });
    return rows.map((c) => ({ name: c.name, ledgerAccountId: c.ledgerAccountId ?? null }));
  },
  async supplierUtilityCollections(db, companyId, before) {
    const out = new Map<string, { uncollected: number; collected: number }>();
    const row = (id: string) => {
      const r = out.get(id) ?? { uncollected: 0, collected: 0 };
      out.set(id, r);
      return r;
    };
    const providers = (await utilitySubledger().providers(db, companyId)).filter((p) => p.supplierId !== null);
    if (providers.length) {
      const charges = await db.utilityCharge.findMany({
        where: { companyId, isDeleted: false, utilityCompanyId: { in: providers.map((p) => p.id) } },
        select: { invoiceId: true },
      });
      const invoiceIds = [...new Set(charges.map((c) => c.invoiceId).filter((x): x is string => !!x))];
      const invoices = invoiceIds.length
        ? (await db.invoice.findMany({ where: { companyId, id: { in: invoiceIds }, isDeleted: false } })).filter((i) => i.status !== "CANCELLED")
        : [];
      for (const inv of invoices) {
        const shares = await invoiceSupplierSharesFor(db, companyId, inv);
        if (!shares.length) continue;
        const charged = invoiceChargeAmounts(inv);
        const list = (
          await db.financialPayment.findMany({ where: { companyId, invoiceId: inv.id, isDeleted: false, status: { not: "REFUNDED" } } })
        ).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
        const splits = allocatePaymentsChronologically(charged, list);
        let paid = emptyCharges();
        for (const p of list) {
          if (before && p.paidAt.getTime() >= before.getTime()) continue;
          paid = sumCharges(paid, splits.get(p.id) ?? emptyCharges());
        }
        const collected = paymentSupplierCollections({ shares, charges: charged, paidBefore: emptyCharges(), paidNow: paid });
        const issued = !before || inv.invoiceDate.getTime() < before.getTime();
        if (issued) for (const s of shares) row(s.supplierId).uncollected += toCents(s.amount);
        for (const c of collected) {
          row(c.supplierId).uncollected -= toCents(c.amount);
          row(c.supplierId).collected += toCents(c.amount);
        }
      }
    }
    return new Map<string, SupplierUtilityCollectionForBooks>(
      [...out].map(([id, r]) => [id, { uncollected: r.uncollected / 100, collected: r.collected / 100 }]),
    );
  },
};

// ------------------------------------------------------------ catch-up

const isActive = (r: { isDeleted?: boolean | null; cancelledAt?: Date | null }) => !r.isDeleted && !r.cancelledAt;
const onOrAfter = (date: Date | null | undefined, start: Date) => !!date && date.getTime() >= start.getTime();

/**
 * pm's records waiting for their Journal Entry, block by block as the books
 * scanned them before the inversion (each candidate carries its block's
 * `CATCH_UP_SEQUENCE`): Invoices, Payments, Expenses, Owner Top-ups and
 * Payouts, Owner Invoices, Owner Invoice Payments. The books drop what is
 * already settled or dated before the start.
 */
async function listWaitingPmDocuments(db: Db, companyId: string, start: Date, warn: (message: string) => void): Promise<CatchUpCandidate[]> {
  const out: CatchUpCandidate[] = [];

  // ------------------------------------------------------- Invoices
  const invoices = await db.invoice.findMany({ where: { companyId, isDeleted: false } });
  const liveInvoices = invoices.filter((i) => i.status !== "CANCELLED");
  const invoiceById = new Map(invoices.map((i) => [i.id, i]));
  for (const invoice of liveInvoices) {
    out.push({
      kind: "INVOICE",
      sequence: CATCH_UP_SEQUENCE.INVOICES,
      source: { type: JOURNAL_SOURCE.INVOICE, id: invoice.id },
      date: invoice.invoiceDate,
      memo: `Invoice ${invoice.invoiceNumber}`,
      lines: async (tx) =>
        planInvoiceJournal({
          charges: invoiceChargeAmounts(invoice),
          // Brief 9 B1 (ledger review D7): not the live Owner when a handover lies after the
          // Invoice period's first day: then the Owner who held that day (core, read via books).
          ownerId: await invoiceOwnerForPosting(tx, companyId, invoice),
          unitId: invoice.unitId,
          buildingId: invoice.buildingId,
          supplierShares: await invoiceSupplierSharesFor(tx, companyId, invoice),
        }),
    });
  }

  // ------------------------------------------------------- Payments
  const payments = (
    await db.financialPayment.findMany({ where: { companyId, isDeleted: false } })
  ).filter((p) => p.status !== "REFUNDED");
  /*
   * REFUNDED PAYMENTS, AND THE THIRD OF THE FIVE PATHS (the owner, 18 November 2026).
   *
   * A refunded Payment is never posted as a Payment: the live path reverses its entry in full, so
   * the Invoice does not count it. For a FULL refund that is the end of it - money in and back out,
   * nothing left behind.
   *
   * A PARTIAL refund is different, and the warning that used to stand here said otherwise to
   * everyone who ran a catch-up: "they moved money in and back out", which is false when only part
   * of it went back. What is left is the kept part, which the live path posts as Other Income
   * (`planRefundKeptJournal`) - and with no Books Start Date it posted nothing, so cash sat in the
   * bank with nothing behind it and no kind would ever post it.
   *
   * EVERY refund movement, not the earliest (the review of this change). The first version of this
   * block used the helper that keeps one movement per reference - reintroducing, one path later and
   * forty lines above the comment that forbids it, the exact loss path 1 had just closed. Two
   * refunds of 100 and 600 on a Payment of 1000 posted 900 of income for 300 of cash, and said
   * nothing. The refunds are summed, and more than one is named, because the live path could only
   * ever have posted the first one (the source holds one entry) and the two then disagree.
   *
   * ON AN OWNER'S UNIT THE KEPT PART IS THE OWNER'S MONEY, LESS THE FEE (the owner, 18 November
   * 2026, 10:00). This block used to say the opposite, at length, and record it as a question in
   * TO-OWNER - which was right at the time, because it was the live path's judgement and reproducing
   * it beat leaving cash with no entry. He answered it: "the 700 that stays is rent collected on
   * somebody else's behalf... the owner is owed the 700, less the fee on it."
   *
   * So the collection the live path recorded for the kept part is read below and passed to the plan,
   * and the catch-up gives the same answer the live path gives. Without that it would replay the
   * overruled answer over every historical partial refund the moment a Company set a start date,
   * which is why he said to change it now.
   */
  const refundedPayments = await db.financialPayment.findMany({
    where: { companyId, status: "REFUNDED" },
  });
  /*
   * NOT FILTERED BY `isDeleted`. `cancelPaymentInBooks` cancels an already-refunded Payment by
   * setting `isDeleted: true`, posts no cash movement for it (`alreadyRefunded`) and reverses only
   * JOURNAL_SOURCE.PAYMENT - so the kept money stays in the bank and the kept entry stands. Filtering
   * it out lost the kept part exactly as filtering a cancelled advance lost its disbursement.
   */
  const paymentRefundMovements = await cashMovementsByReference(db, companyId, CASH_AND_BANK_REFERENCE.PAYMENT_REFUND);
  /*
   * WHAT THE OWNER WAS CREDITED FOR THE KEPT PART (the owner, 18 November 2026, 10:00: the kept part
   * is the owner's money less the fee). The live path writes these rows under their own reference
   * type, and the Owner Ledger does not consult the books - so they are there even for a Company
   * that never started its books, which is exactly the case this candidate exists for.
   */
  const keptOwnerRows = await db.ownerLedgerTransaction.findMany({
    where: {
      companyId,
      isDeleted: false,
      referenceType: PAYMENT_REFUND_KEPT_OWNER_LEDGER_REFERENCE,
      type: { in: [OwnerLedgerType.RENT_INCOME, OwnerLedgerType.SERVICE_FEE, OwnerLedgerType.OTHER_FEE] },
    },
    select: { ownerId: true, type: true, amount: true, referenceId: true },
  });
  const keptOwnerByPayment = new Map<string, { ownerId: string; type: string; amount: number }[]>();
  for (const r of keptOwnerRows) {
    if (!r.referenceId) continue;
    keptOwnerByPayment.set(r.referenceId, [...(keptOwnerByPayment.get(r.referenceId) ?? []), r]);
  }
  // Asked for by a filter, never read off the row: `fromHoldingDeposit` is in the global omit config,
  // so it is `undefined` on every whole-row read (the block above does the same for live Payments).
  const refundedFromHolding = await holdingDepositPaymentIds(
    db,
    companyId,
    refundedPayments.map((p) => p.id),
  );
  let fullyRefunded = 0;
  const unexplained: string[] = [];
  const overRefunded: string[] = [];
  const multiRefunded: string[] = [];
  for (const payment of refundedPayments) {
    const debits = (paymentRefundMovements.get(payment.id) ?? []).filter((m) => m.type === "DEBIT");
    const last = debits[debits.length - 1];
    if (!last) {
      // No movement: cancelled rather than refunded, or data older than the movements. The amount
      // cannot be known from here, so it is said and not guessed.
      if (onOrAfter(payment.paidAt, start)) unexplained.push(payment.receiptNumber);
      continue;
    }
    const accountId = payment.accountId;
    const paymentAmount = payment.amount;
    const refundAmount = Math.round(debits.reduce((n, m) => n + m.amount, 0) * 100) / 100;
    /*
     * A Payment whose cash never arrived as cash: a Security Deposit applied to rent at move-out, or
     * a reservation's holding deposit transferred to the Lease. Debiting the Cash & Bank Account for
     * what was kept would invent cash that never came in. Not reachable through the refund routes
     * today - both demand a gateway reference - and `refundPaymentInBooks` has no guard, so it is
     * refused here rather than posted wrong.
     */
    if (payment.fromSecurityDeposit || refundedFromHolding.has(payment.id)) {
      warn(
        `Payment ${payment.receiptNumber} was refunded but its money never arrived as cash (it came from a deposit); what was kept is not posted. Check it on the Payments page.`,
      );
      continue;
    }
    if (debits.length > 1) {
      multiRefunded.push(`${payment.receiptNumber} (${debits.length})`);
    }
    const lines = planRefundKeptJournal({
      accountId,
      paymentAmount,
      refundAmount,
      // The same answer the live path gives: the owner's money, less the fee, read from what the
      // live path recorded rather than worked out again here.
      ownerCollection: collectionOf(keptOwnerByPayment.get(payment.id) ?? []),
      unitId: payment.unitId,
    });
    if (!lines) {
      // The plan is the one arbiter of whether anything was kept, so the figure is not computed
      // twice. Nothing kept means a full refund - or, if the refunds exceed the Payment, something
      // nobody can describe from here, and the two are not the same sentence.
      if (refundAmount > paymentAmount + 0.005) overRefunded.push(payment.receiptNumber);
      else if (onOrAfter(last.createdAt, start)) fullyRefunded += 1;
      continue;
    }
    /*
     * THE REFUND ON THE FAR SIDE OF THE START FROM THE PAYMENT. The candidate is dated by the
     * refund's own movement, so a refund before the start is dropped by the books - and the kept
     * cash then lands in the Opening Balances as equity instead of Other Income. The money is not
     * lost; the period is, and nobody would be told. Path 1 warns on the mirror of this, so this
     * does too.
     */
    if (last.createdAt.getTime() < start.getTime()) {
      warn(
        `Payment ${payment.receiptNumber} was refunded on ${last.createdAt.toISOString().slice(0, 10)}, before the start, so what it kept is counted in the Opening Balances rather than as income. Check it on the Payments page.`,
      );
    }
    out.push({
      kind: "PAYMENT_REFUND_KEPT",
      sequence: CATCH_UP_SEQUENCE.PAYMENTS,
      source: { type: JOURNAL_SOURCE.PAYMENT_REFUND_KEPT, id: payment.id },
      date: last.createdAt,
      memo: `Kept from partly refunded Payment ${payment.receiptNumber}`,
      createdById: payment.recordedById,
      lines: async () => lines,
    });
  }
  if (fullyRefunded > 0) {
    /*
     * COUNTED ON THE REFUND'S OWN DAY, which is the same basis the candidate is filtered by. The
     * first version counted every full refund in the company's history, including ones correctly
     * inside the Opening Balances - and this preview runs on every System Start page load, polling
     * every four seconds, telling the reader to go and check records that were never their problem.
     */
    warn(
      `${fullyRefunded} fully refunded Payment(s) were not posted: money moved in and all of it back out, so there is nothing to record. Check them on the Payments page.`,
    );
  }
  if (overRefunded.length > 0) {
    warn(
      `${overRefunded.length} Payment(s) were refunded for MORE than they were paid, which cannot be right: ${overRefunded
        .slice(0, 5)
        .join(", ")}${overRefunded.length > 5 ? "…" : ""}. Nothing is posted for them. Check them on the Payments page.`,
    );
  }
  if (multiRefunded.length > 0) {
    warn(
      `${multiRefunded.length} Payment(s) have more than one refund payment: ${multiRefunded
        .slice(0, 5)
        .join(", ")}${multiRefunded.length > 5 ? "…" : ""}. What they kept is posted from the total refunded, which may differ from what was recorded at the time. Check them on the Payments page.`,
    );
  }
  if (unexplained.length > 0) {
    warn(
      `${unexplained.length} refunded Payment(s) dated on or after the start have no refund movement to read, so what was kept cannot be worked out: ${unexplained
        .slice(0, 5)
        .join(", ")}${unexplained.length > 5 ? "…" : ""}. Check them on the Payments page.`,
    );
  }
  const byInvoice = new Map<string, typeof payments>();
  for (const p of payments) {
    if (p.invoiceId) byInvoice.set(p.invoiceId, [...(byInvoice.get(p.invoiceId) ?? []), p]);
  }
  const ownerRows = await db.ownerLedgerTransaction.findMany({
    where: {
      companyId,
      isDeleted: false,
      referenceType: PAYMENT_OWNER_LEDGER_REFERENCE,
      type: { in: [OwnerLedgerType.RENT_INCOME, OwnerLedgerType.SERVICE_FEE, OwnerLedgerType.OTHER_FEE] },
    },
    select: { ownerId: true, type: true, amount: true, referenceId: true },
  });
  const ownerRowsByPayment = new Map<string, typeof ownerRows>();
  for (const r of ownerRows) {
    if (r.referenceId) ownerRowsByPayment.set(r.referenceId, [...(ownerRowsByPayment.get(r.referenceId) ?? []), r]);
  }
  const splits = new Map<string, ReturnType<typeof storedPaymentCharges>>();
  for (const [invoiceId, list] of byInvoice) {
    const invoice = invoiceById.get(invoiceId);
    if (!invoice) continue;
    const ordered = [...list].sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
    for (const [id, split] of allocatePaymentsChronologically(invoiceChargeAmounts(invoice), ordered)) splits.set(id, split);
  }
  // brief 15 C: a transferred holding deposit posts from Holding Deposits Held, never as cash.
  const fromHolding = await holdingDepositPaymentIds(db, companyId, payments.map((p) => p.id));
  for (const payment of payments) {
    const invoice = payment.invoiceId ? invoiceById.get(payment.invoiceId) : undefined;
    const rentShare = splits.get(payment.id)?.RENT ?? storedPaymentCharges(payment)?.RENT ?? payment.amount;
    out.push({
      kind: "PAYMENT",
      sequence: CATCH_UP_SEQUENCE.PAYMENTS,
      source: { type: JOURNAL_SOURCE.PAYMENT, id: payment.id },
      date: payment.paidAt,
      memo: paymentMemo({ ...payment, fromHoldingDeposit: fromHolding.has(payment.id) }),
      createdById: payment.recordedById,
      lines: async (tx) => {
        const owner = collectionOf(ownerRowsByPayment.get(payment.id) ?? []);
        const posted = invoice ? await invoicePostedRentSide(tx, companyId, invoice.id) : null;
        return planPaymentJournal({
          amount: payment.amount,
          accountId: payment.accountId,
          fromSecurityDeposit: payment.fromSecurityDeposit,
          holdingDepositAccountId: await holdingDepositAccountFor(tx, companyId, fromHolding.has(payment.id)),
          rentShare,
          invoiceRentSide: posted?.side ?? (owner ? "OWNER" : "COMPANY"),
          ownerCollection: owner,
          unitId: payment.unitId ?? invoice?.unitId ?? null,
          buildingId: invoice?.buildingId ?? null,
          supplierCollections: invoice
            ? await paymentSupplierCollectionsFor(tx, companyId, {
                invoice,
                paymentId: payment.id,
                paidAt: payment.paidAt,
                paidNow: splits.get(payment.id) ?? storedPaymentCharges(payment) ?? emptyCharges(),
              })
            : [],
        });
      },
    });
  }

  // ------------------------------------------------------- Expenses
  const expenses = (await db.expense.findMany({ where: { companyId } })).filter(isActive);
  const charges = await db.ownerLedgerTransaction.findMany({
    where: { companyId, isDeleted: false, type: OwnerLedgerType.OWNER_CHARGE, referenceType: OWNER_CHARGE_EXPENSE_REFERENCE },
    select: { ownerId: true, referenceId: true },
  });
  const chargedOwner = new Map(charges.map((c) => [c.referenceId, c.ownerId]));
  for (const expense of expenses) {
    if (!expense.accountId) continue;
    out.push({
      kind: "EXPENSE",
      sequence: CATCH_UP_SEQUENCE.EXPENSES,
      source: { type: JOURNAL_SOURCE.EXPENSE, id: expense.id },
      date: expenseDateOf(expense),
      memo: `Expense: ${expense.title}`,
      lines: async () =>
        planExpenseJournal({
          amount: expense.amount,
          expenseCategoryId: expense.categoryId,
          accountId: expense.accountId,
          buildingId: expense.buildingId,
          unitId: expense.unitId,
          chargedOwnerId: chargedOwner.get(expense.id) ?? null,
        }),
    });
  }
  const noAccount = expenses.filter((e) => !e.accountId && onOrAfter(expenseDateOf(e), start));
  if (noAccount.length) {
    warn(
      `${noAccount.length} Expense(s) have no Cash & Bank Account, so no money left any account and they cannot post (${noAccount
        .slice(0, 3)
        .map((e) => e.title)
        .join(", ")}${noAccount.length > 3 ? "…" : ""}). Choose the account they were paid from, or record them as owed to a Supplier.`,
    );
  }

  // ------------------------------------------- Owner Top-ups and Payouts
  const topUpCash = await cashTransactionsByReference(db, companyId, CASH_AND_BANK_REFERENCE.OWNER_TOP_UP);
  const payoutCash = await cashTransactionsByReference(db, companyId, CASH_AND_BANK_REFERENCE.OWNER_PAYOUT);
  const ownerMoney = await db.ownerLedgerTransaction.findMany({
    where: { companyId, isDeleted: false, type: { in: [OwnerLedgerType.OWNER_TOP_UP, OwnerLedgerType.OWNER_PAYOUT] } },
  });
  for (const row of ownerMoney) {
    const topUp = row.type === OwnerLedgerType.OWNER_TOP_UP;
    const cash = (topUp ? topUpCash : payoutCash).get(row.id);
    if (!cash) continue; // legacy row with no Cash & Bank movement: part of the Owner Ledger only
    const input = { ownerId: row.ownerId, accountId: cash.accountId, amount: row.amount };
    out.push({
      kind: topUp ? "OWNER_TOP_UP" : "OWNER_PAYOUT",
      sequence: CATCH_UP_SEQUENCE.OWNER_MONEY,
      source: { type: topUp ? JOURNAL_SOURCE.OWNER_TOP_UP : JOURNAL_SOURCE.OWNER_PAYOUT, id: row.id },
      date: row.createdAt,
      memo: topUp ? "Owner Top-up" : "Owner Payout",
      createdById: row.recordedById,
      lines: async () => (topUp ? planOwnerTopUpJournal(input) : planOwnerPayoutJournal(input)),
    });
  }

  // ------------------------------------------------------ Owner Invoices
  const ownerInvoices = (await db.ownerInvoice.findMany({ where: { companyId } })).filter((i) => i.status !== "CANCELLED");
  const ownerInvoiceById = new Map(ownerInvoices.map((i) => [i.id, i]));
  if (ownerInvoices.length) {
    const lines = await db.ownerInvoiceLine.findMany({
      where: { companyId, ownerInvoiceId: { in: ownerInvoices.map((i) => i.id) } },
    });
    for (const inv of ownerInvoices) {
      out.push({
        kind: "OWNER_INVOICE",
        sequence: CATCH_UP_SEQUENCE.OWNER_INVOICES,
        source: { type: JOURNAL_SOURCE.OWNER_INVOICE, id: inv.id },
        date: inv.invoiceDate,
        memo: `Owner Invoice ${inv.invoiceNumber}`,
        createdById: inv.createdById,
        lines: async () =>
          planOwnerInvoiceJournal({
            ownerId: inv.ownerId,
            lines: lines.filter((l) => l.ownerInvoiceId === inv.id).map((l) => ({ amount: l.amount, unitId: l.unitId, buildingId: l.buildingId })),
          }),
      });
    }
  }
  for (const p of await db.ownerInvoicePayment.findMany({ where: { companyId, isCancelled: false } })) {
    const inv = ownerInvoiceById.get(p.ownerInvoiceId);
    out.push({
      kind: "OWNER_INVOICE_PAYMENT",
      sequence: CATCH_UP_SEQUENCE.OWNER_INVOICE_PAYMENTS,
      source: { type: JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT, id: p.id },
      date: p.paidAt,
      memo: `Owner Invoice Payment ${p.receiptNumber}${inv ? ` (${inv.invoiceNumber})` : ""}${p.source === "OWNER_BALANCE" ? " from Owner balance" : ""}`,
      createdById: p.recordedById,
      lines: async () => planOwnerInvoicePaymentJournal(p),
    });
  }

  // --------------------------------------- Security Deposit refunds (the owner, 18 November 2026)
  //
  // The first of the five paths with no catch-up kind, and the one that mattered most: cash leaves
  // a Cash & Bank Account, and for a Company with no Books Start Date NOTHING would ever post it.
  //
  // The evidence is the cash movement, which is the only record of the amount and the account. The
  // DATE is the refund date the user typed, which is also the date the live posting now uses - so a
  // refund caught up here lands on the same day it lands when the books are already open. A Lease
  // with no typed date falls back to the movement's own day, the only other date there is.
  /*
   * EVERY movement under the reference, not the first one (the review of 18 November 2026).
   *
   * The one-refund-per-lease guard landed yesterday, so LEGACY data can hold two
   * SECURITY_DEPOSIT_REFUND debits on one lease. A helper that keeps one of them would post the
   * first refund's amount and date and never mention the second - the loss the comment below
   * refuses to accept, arriving through the other door, and invisible because the row it kept is a
   * DEBIT so the type warning cannot fire.
   */
  /*
   * MOVE-OUT DEDUCTIONS (the owner, 18 November 2026, the fourth of the five paths).
   *
   * Damages go to the Owner of the Unit; cleaning and anything else are the Company's. The
   * unpaid-rent part is not here on purpose - it is recorded as Payments "from security deposit" and
   * posts with them.
   *
   * WHO the damages went to is the one fact the Lease does not hold, and the Owner Ledger does: the
   * DAMAGE_DEDUCTION row the live path writes against the Lease. No row with damages > 0 means the
   * Unit had no Owner and the Company kept them, which is what the plan takes `null` for - so the
   * absence is information, not a gap.
   *
   * Dated by `terminatedAt ?? moveOutDate`, which is what the Opening Balances read for these
   * deductions and, since this change, what the live path uses too.
   *
   * Soft-deleted Leases are listed, as they are for the refund: the Owner was credited and the
   * income recognised, and deleting the Lease does not take that back.
   */
  /*
   * A LEASE THAT HAS ACTUALLY ENDED, not merely one with a number in a field (the review of this
   * change). The first version asked only for a deduction above zero - and both deduction fields and
   * `moveOutDate` are writable through the ordinary Lease edit on an ACTIVE Lease, so a tenant who
   * had not moved out was listed and posted: a settlement that never happened. The refund block
   * below keys off a cash movement, which is an event; this keys off the Lease having ended.
   */
  const settledLeases = await db.lease.findMany({
    where: {
      companyId,
      // The Lease having ENDED is the event. The DATE is a separate question, warned about below
      // when there is none - requiring one here would have made that warning dead code.
      status: { in: [LeaseStatus.TERMINATED, LeaseStatus.CANCELLED, LeaseStatus.EXPIRED] },
      OR: [
        { depositDeductionDamages: { gt: 0 } },
        { depositDeductionCleaning: { gt: 0 } },
        { depositDeductionOther: { gt: 0 } },
      ],
    },
    select: {
      id: true,
      unitId: true,
      terminatedAt: true,
      moveOutDate: true,
      depositDeductionDamages: true,
      depositDeductionCleaning: true,
      depositDeductionOther: true,
      unit: { select: { buildingId: true } },
    },
  });
  if (settledLeases.length) {
    const damageRows = await db.ownerLedgerTransaction.findMany({
      where: {
        companyId,
        isDeleted: false,
        type: OwnerLedgerType.DAMAGE_DEDUCTION,
        referenceType: DEPOSIT_SETTLEMENT_REFERENCE,
        referenceId: { in: settledLeases.map((l) => l.id) },
      },
      select: { referenceId: true, ownerId: true },
    });
    const damagesOwnerOf = new Map(damageRows.map((r) => [r.referenceId as string, r.ownerId]));
    for (const lease of settledLeases) {
      const settledAt = lease.terminatedAt ?? lease.moveOutDate;
      if (!settledAt) {
        warn(`Lease ${lease.id} has move-out deductions but no move-out or termination date, so they cannot be dated; they were not posted.`);
        continue;
      }
      /*
       * THE FIGURES THROUGH THE LIVE PATH'S OWN FUNCTION (F6). Summing then rounding is not the same
       * function as rounding each component then summing: 0.005 of cleaning and 0.005 of other is
       * 0.02 live and 0.01 that way, and a negative component is clamped live and was not here.
       * Unreachable through the schemas, reachable from imported rows - and "to the cent" was the
       * claim, so it is one function.
       */
      const figures = settleSecurityDeposit({
        held: Number.MAX_SAFE_INTEGER,
        damages: lease.depositDeductionDamages,
        cleaning: lease.depositDeductionCleaning,
        other: lease.depositDeductionOther,
      });
      const damagesOwnerId = damagesOwnerOf.get(lease.id) ?? null;
      /*
       * WHERE THE DAMAGES SHOULD HAVE GONE TO AN OWNER AND NO ROW SAYS SO (F4). I had written that
       * the absence of a DAMAGE_DEDUCTION row means the Unit had no Owner and the Company kept them.
       * That is one cause of absence; the review found another - `updateLease` can set a Lease
       * TERMINATED and write its deduction fields WITHOUT reaching `applyDepositSettlement`, so no
       * row is ever written. Booking the Owner's damages as the Company's income on that evidence is
       * a decision this code is not entitled to make, so it says so instead.
       */
      if (figures.damagesToOwner > 0 && !damagesOwnerId) {
        const owner = await findActiveUnitOwnerId(db, companyId, lease.unitId);
        if (owner) {
          warn(
            `Lease ${lease.id} deducted ${figures.damagesToOwner} for damages and its Unit has an Owner, but no Owner Ledger row records the deduction; it is posted as the Company's income. Check the move-out on the Lease.`,
          );
        }
      }
      const lines = planDepositSettlementJournal({
        damages: figures.damagesToOwner,
        damagesOwnerId,
        retainedByCompany: figures.retainedByCompany,
        unitId: lease.unitId,
        buildingId: lease.unit?.buildingId ?? null,
      });
      if (!lines) continue;
      out.push({
        kind: "DEPOSIT_SETTLEMENT",
        sequence: CATCH_UP_SEQUENCE.SECURITY_DEPOSITS,
        source: { type: JOURNAL_SOURCE.DEPOSIT_SETTLEMENT, id: lease.id },
        date: settledAt,
        memo: "Security Deposit deductions at move-out",
        lines: async () => lines,
      });
    }
  }

  const refundMovements = await cashMovementsByReference(db, companyId, CASH_AND_BANK_REFERENCE.SECURITY_DEPOSIT_REFUND);
  if (refundMovements.size) {
    const refundLeases = await db.lease.findMany({
      where: { companyId, id: { in: [...refundMovements.keys()] } },
      select: { id: true, unitId: true, refundDate: true, unit: { select: { buildingId: true } } },
    });
    for (const lease of refundLeases) {
      const movements = refundMovements.get(lease.id) ?? [];
      const cash = movements[0];
      if (!cash) continue;
      // One Lease can hold ONE refund entry - the journal source is (SECURITY_DEPOSIT_REFUND,
      // leaseId) - so a second debit can never be posted, whatever it is. Named, not dropped.
      const extra = movements.slice(1).filter((m) => m.type === "DEBIT");
      if (extra.length) {
        warn(
          `Lease ${lease.id} has ${extra.length + 1} Security Deposit refund payment(s); only the first (${cash.amount}) is posted, because one Lease holds one refund entry. Check them on the Lease.`,
        );
      }
      if (cash.type !== "DEBIT") {
        /*
         * Today no CREDIT can carry this reference - `planSecurityDepositRefundEntries` is money
         * out only, and there is no un-refund path. It is said rather than skipped silently because
         * a future correction would arrive in exactly this shape, and `continue` on its own would
         * lose the refund with nobody told (review of 18 November 2026).
         */
        warn(`Lease ${lease.id}: the Security Deposit refund movement is a ${cash.type}, not money out; it was not posted.`);
        continue;
      }
      const { accountId, amount } = cash;
      /*
       * WHEN THE TYPED DATE AND THE DAY THE MONEY LEFT FALL ON DIFFERENT SIDES OF THE START.
       *
       * The filter below runs on the typed date, and that is deliberate: `opening-balances.service`
       * reads the same field the mirror way, netting a refund dated before the start off the
       * deposit held AT the start. The two agree. But when the typed date is before the start and
       * the cash left after it, the refund is in neither - the Opening Balances take it as already
       * gone, while the money actually left on a day the operator counted as open books. Nobody can
       * decide that from here, and every block beside this one warns where it cannot: so does this.
       */
      const typed = lease.refundDate;
      if (typed && typed.getTime() < start.getTime() && cash.createdAt.getTime() >= start.getTime()) {
        warn(
          `Lease ${lease.id}: its Security Deposit refund is dated ${typed.toISOString().slice(0, 10)}, before the start, but the money left on ${cash.createdAt.toISOString().slice(0, 10)}. It is counted in the Opening Balances and has no Journal Entry; check the refund date on the Lease.`,
        );
      }
      out.push({
        kind: "SECURITY_DEPOSIT_REFUND",
        sequence: CATCH_UP_SEQUENCE.SECURITY_DEPOSITS,
        source: { type: JOURNAL_SOURCE.SECURITY_DEPOSIT_REFUND, id: lease.id },
        date: lease.refundDate ?? cash.createdAt,
        memo: "Security Deposit refunded to the Tenant",
        lines: async () =>
          planSecurityDepositRefundJournal({ accountId, amount, unitId: lease.unitId, buildingId: lease.unit?.buildingId ?? null }),
      });
    }
  }

  return out;
}

// ------------------------------------------------------------ source descriptions

/**
 * What pm says about the records behind Journal Entries, for the accounting
 * screens (P2-1 slice 7a; the books' `lineContexts`, `sourceLinks` and
 * `tenantOfLines` reads, moved line for line): the Tenant of an Invoice, a
 * Payment or a Lease (its first Tenant), the Owner behind Owner money, the
 * Owner Invoice behind its payment.
 */
async function describePmSources(db: Db, refs: SourceRef[]): Promise<Map<string, SourceDescription>> {
  const ids = (...types: string[]) => refs.filter((r) => types.includes(r.type)).map((r) => r.id);
  const invoiceIds = ids(JOURNAL_SOURCE.INVOICE);
  const paymentIds = ids(JOURNAL_SOURCE.PAYMENT, JOURNAL_SOURCE.PAYMENT_REFUND_KEPT);
  const leaseIds = ids(JOURNAL_SOURCE.DEPOSIT_SETTLEMENT, JOURNAL_SOURCE.SECURITY_DEPOSIT_REFUND);
  const ownerMoneyIds = ids(JOURNAL_SOURCE.OWNER_PAYOUT, JOURNAL_SOURCE.OWNER_TOP_UP);
  const ownerInvoicePaymentIds = ids(JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT);
  // brief 14 D (ledger review F3): a holding deposit's Reservation, whose "View" opens from its Unit.
  const reservationIds = ids(JOURNAL_SOURCE.HOLDING_DEPOSIT_RECEIVED, JOURNAL_SOURCE.HOLDING_DEPOSIT_REFUND, JOURNAL_SOURCE.HOLDING_DEPOSIT_FORFEIT);
  // brief 15 C (ledger review F6): scoped to the entries' Companies; a ref without one is left bare (fails closed).
  const reservationCompanies = [...new Set(refs.filter((r) => reservationIds.includes(r.id) && r.companyId).map((r) => r.companyId as string))];
  const reservations =
    reservationIds.length && reservationCompanies.length
      ? await db.reservation.findMany({ where: { id: { in: reservationIds }, companyId: { in: reservationCompanies } }, select: { id: true, unitId: true } })
      : [];
  const unitOfReservation = new Map(reservations.map((r) => [r.id, r.unitId] as [string, string]));
  const [invoices, payments, leaseTenants, ownerMoney, ownerInvoicePayments] = await Promise.all([
    invoiceIds.length ? db.invoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, tenantId: true } }) : [],
    paymentIds.length ? db.financialPayment.findMany({ where: { id: { in: paymentIds } }, select: { id: true, tenantId: true } }) : [],
    leaseIds.length ? db.leaseTenant.findMany({ where: { leaseId: { in: leaseIds } }, select: { leaseId: true, tenantId: true } }) : [],
    ownerMoneyIds.length ? db.ownerLedgerTransaction.findMany({ where: { id: { in: ownerMoneyIds } }, select: { id: true, ownerId: true } }) : [],
    ownerInvoicePaymentIds.length
      ? db.ownerInvoicePayment.findMany({ where: { id: { in: ownerInvoicePaymentIds } }, select: { id: true, ownerInvoiceId: true } })
      : [],
  ]);
  const tenantOfInvoice = new Map(invoices.map((i) => [i.id, i.tenantId] as [string, string]));
  const tenantOfPayment = new Map(payments.map((p) => [p.id, p.tenantId] as [string, string]));
  // A Lease's first Tenant (the first LeaseTenant row, as the books took it).
  const tenantOfLease = new Map<string, string>();
  for (const lt of leaseTenants) if (!tenantOfLease.has(lt.leaseId)) tenantOfLease.set(lt.leaseId, lt.tenantId);
  const ownerOf = new Map(ownerMoney.map((t) => [t.id, t.ownerId] as [string, string]));
  const ownerInvoiceOf = new Map(ownerInvoicePayments.map((p) => [p.id, p.ownerInvoiceId] as [string, string]));
  const out = new Map<string, SourceDescription>();
  for (const ref of refs) {
    let d: SourceDescription | undefined;
    switch (ref.type) {
      case JOURNAL_SOURCE.INVOICE: {
        const t = tenantOfInvoice.get(ref.id);
        if (t) d = { tenantId: t };
        break;
      }
      case JOURNAL_SOURCE.PAYMENT:
      case JOURNAL_SOURCE.PAYMENT_REFUND_KEPT: {
        const t = tenantOfPayment.get(ref.id);
        if (t) d = { tenantId: t };
        break;
      }
      case JOURNAL_SOURCE.DEPOSIT_SETTLEMENT:
      case JOURNAL_SOURCE.SECURITY_DEPOSIT_REFUND: {
        const t = tenantOfLease.get(ref.id);
        if (t) d = { tenantId: t };
        break;
      }
      case JOURNAL_SOURCE.HOLDING_DEPOSIT_RECEIVED:
      case JOURNAL_SOURCE.HOLDING_DEPOSIT_REFUND:
      case JOURNAL_SOURCE.HOLDING_DEPOSIT_FORFEIT: {
        const u = unitOfReservation.get(ref.id);
        if (u) d = { parentId: u };
        break;
      }
      case JOURNAL_SOURCE.OWNER_PAYOUT:
      case JOURNAL_SOURCE.OWNER_TOP_UP: {
        const o = ownerOf.get(ref.id);
        if (o) d = { parentId: o };
        break;
      }
      case JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT: {
        const p = ownerInvoiceOf.get(ref.id);
        if (p) d = { parentId: p };
        break;
      }
    }
    if (d) out.set(sourceKey(ref), d);
  }
  return out;
}

/** Plug the pm area into the books' ports. Idempotent. */
export function registerPmBooksPorts(): void {
  registerPmSubledger(pmSubledger);
  // R9-25: the books' payment rail hands a rent Invoice's WaafiPay events to pm.
  registerPmPaymentRail();
  registerSourceDescriber({
    area: "pm",
    types: [
      JOURNAL_SOURCE.INVOICE,
      JOURNAL_SOURCE.PAYMENT,
      JOURNAL_SOURCE.PAYMENT_REFUND_KEPT,
      JOURNAL_SOURCE.DEPOSIT_SETTLEMENT,
      JOURNAL_SOURCE.SECURITY_DEPOSIT_REFUND,
      JOURNAL_SOURCE.OWNER_PAYOUT,
      JOURNAL_SOURCE.OWNER_TOP_UP,
      JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT,
      // brief 14 D (ledger review F3)
      JOURNAL_SOURCE.HOLDING_DEPOSIT_RECEIVED,
      JOURNAL_SOURCE.HOLDING_DEPOSIT_REFUND,
      // brief 15 C (R10-R6 (a))
      JOURNAL_SOURCE.HOLDING_DEPOSIT_FORFEIT,
    ],
    describe: describePmSources,
  });
  registerCatchUpProvider({
    area: "pm",
    kinds: [
      "INVOICE",
      "PAYMENT",
      "EXPENSE",
      "OWNER_TOP_UP",
      "OWNER_PAYOUT",
      "OWNER_INVOICE",
      "OWNER_INVOICE_PAYMENT",
      "SECURITY_DEPOSIT_REFUND",
      "PAYMENT_REFUND_KEPT",
      "DEPOSIT_SETTLEMENT",
    ],
    sequence: CATCH_UP_SEQUENCE.PM_DOCUMENTS,
    sequences: [
      CATCH_UP_SEQUENCE.INVOICES,
      CATCH_UP_SEQUENCE.PAYMENTS,
      CATCH_UP_SEQUENCE.EXPENSES,
      CATCH_UP_SEQUENCE.OWNER_MONEY,
      CATCH_UP_SEQUENCE.OWNER_INVOICES,
      CATCH_UP_SEQUENCE.OWNER_INVOICE_PAYMENTS,
      CATCH_UP_SEQUENCE.SECURITY_DEPOSITS,
    ],
    listWaiting: listWaitingPmDocuments,
    // Invoices carrying a Supplier's utility share are re-posted once (and after a Provider's Supplier changes).
    async beforeCatchUp(db, companyId, run) {
      const reposted = await repostSupplierUtilities(companyId, { db, run });
      return reposted.invoices || reposted.payments || reposted.failed
        ? `Supplier utility re-post for ${companyId}: ${reposted.invoices} Invoice(s), ${reposted.payments} Payment(s), ${reposted.failed} failed`
        : null;
    },
  });
}
