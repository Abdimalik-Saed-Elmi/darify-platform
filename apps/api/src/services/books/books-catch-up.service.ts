import { OwnerLedgerType, type Prisma } from "@prisma/client";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE } from "@/services/financial/cash-and-bank-rules";
import {
  allocatePaymentsChronologically,
  emptyCharges,
  invoiceChargeAmounts,
  storedPaymentCharges,
} from "@/services/financial/charges";
import { OWNER_CHARGE_EXPENSE_REFERENCE } from "@/services/owner-charge.service";
import { collectionOf } from "@/services/owner-ledger.service";
import { invoiceSupplierSharesFor, paymentSupplierCollectionsFor } from "./supplier-utility.service";
import { repostSupplierUtilities } from "./supplier-utility-repost.service";
import logger from "@/utils/logger";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "./posting-failure.service";
import { COMPANY_BOOK, ensureChartOfAccounts, getBooksStartDate, postJournalEntry, type JournalSource } from "./books.service";
import { expenseDateOf } from "./event-postings.service";
import { invoiceOwnerForPosting, invoicePostedRentSide, PAYMENT_OWNER_LEDGER_REFERENCE } from "./rent-postings.service";
import {
  JOURNAL_SOURCE,
  planAdvanceDisbursementJournal,
  planCashAndBankOpeningJournal,
  planExpenseJournal,
  planSalaryPaymentJournal,
  planTransferJournal,
  type JournalLineInput,
} from "./posting-plans";
import {
  planInvoiceJournal,
  planOwnerInvoiceJournal,
  planOwnerInvoicePaymentJournal,
  planOwnerPayoutJournal,
  planOwnerTopUpJournal,
  planPaymentJournal,
} from "./rent-posting-plans";
import { adjustmentPosting, batchPosting, salePosting, usagePosting } from "./stock-postings.service";
import { planShopAccountPaymentJournal } from "./stock-posting-plans";
import {
  planBulkUtilityBillJournal,
  planBulkUtilityBillPaymentJournal,
  planSupplierBillJournal,
  planSupplierPaymentJournal,
} from "./utility-posting-plans";

/**
 * Catch-up: records dated on or after the Books Start Date that were saved
 * before the books were switched on (the start date was set later, in the
 * past). They are too new for the Opening Balances and never got their own
 * Journal Entry, so the Chart of Accounts would miss them.
 *
 * Each one is posted from the saved record only — its Journal Entry, dated the
 * event. Nothing else is touched: its cash, Owner Ledger and stock moved when
 * it was recorded. A source that has ever had an entry (even a reversed one)
 * is left alone, so running this again never double-posts. Records that were
 * cancelled, voided or deleted before the books started moved nothing in the
 * end and are skipped.
 *
 * Runs after the Books Start Date is set, and again on demand.
 */

type Db = Prisma.TransactionClient;

/** One record waiting for its Journal Entry. */
type Pending = {
  kind: CatchUpKind;
  source: JournalSource;
  date: Date;
  memo: string;
  /** Built inside the posting transaction (some read entries posted just before). */
  lines: (tx: Db) => Promise<JournalLineInput[] | null>;
  createdById?: string | null;
};

export const CATCH_UP_KINDS = [
  "INVOICE",
  "PAYMENT",
  "EXPENSE",
  "TRANSFER",
  "CASH_AND_BANK_OPENING",
  "OWNER_TOP_UP",
  "OWNER_PAYOUT",
  "OWNER_INVOICE",
  "OWNER_INVOICE_PAYMENT",
  "BULK_UTILITY_BILL",
  "BULK_UTILITY_BILL_PAYMENT",
  "SUPPLIER_BILL",
  "SUPPLIER_PAYMENT",
  "PAYROLL_LINE",
  "SALARY_ADVANCE",
  "STOCK",
  "SHOP",
] as const;
export type CatchUpKind = (typeof CATCH_UP_KINDS)[number];

export const CATCH_UP_LABELS: Record<CatchUpKind, string> = {
  INVOICE: "Invoices",
  PAYMENT: "Payments",
  EXPENSE: "Expenses",
  TRANSFER: "Transfers",
  CASH_AND_BANK_OPENING: "Cash & Bank Opening Balances",
  OWNER_TOP_UP: "Owner Top-ups",
  OWNER_PAYOUT: "Owner Payouts",
  OWNER_INVOICE: "Owner Invoices",
  OWNER_INVOICE_PAYMENT: "Owner Invoice Payments",
  BULK_UTILITY_BILL: "Supplier utility bills",
  BULK_UTILITY_BILL_PAYMENT: "Supplier utility bill payments",
  SUPPLIER_BILL: "Supplier Bills",
  SUPPLIER_PAYMENT: "Supplier payments",
  PAYROLL_LINE: "Salary payments",
  SALARY_ADVANCE: "Salary advances",
  STOCK: "Stock movements",
  SHOP: "Shop sales and payments",
};

export type CatchUpResult = {
  booksStartDate: Date | null;
  /** Records found per kind (dry run) or posted per kind. */
  counts: Partial<Record<CatchUpKind, number>>;
  total: number;
  /** Records that could not be posted, with why. */
  failed: { kind: CatchUpKind; id: string; error: string }[];
  /** Things the catch-up does not post that an admin should look at. */
  warnings: string[];
};

const isActive = (r: { isDeleted?: boolean | null; cancelledAt?: Date | null }) => !r.isDeleted && !r.cancelledAt;
const onOrAfter = (date: Date | null | undefined, start: Date) => !!date && date.getTime() >= start.getTime();

/** Reason prefix on entries reversed because the System Start Date moved later. */
export const START_DATE_CHANGE_REASON = "System Start Date changed";

/**
 * Every source that is settled in the books, as "<type>:<id>": its latest entry
 * is active, or was reversed for a business reason (cancelled, edited…). A
 * source whose latest entry was reversed only because the System Start Date
 * moved later is waiting again — it posts if the date moves back.
 */
async function postedSources(db: Db, companyId: string): Promise<Set<string>> {
  const rows = await db.journalEntry.findMany({
    where: { companyId },
    select: { sourceType: true, sourceId: true, reversedAt: true, reversalOfId: true, reason: true, createdAt: true },
  });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    if (!r.sourceId || r.reversalOfId) continue;
    const key = `${r.sourceType}:${r.sourceId}`;
    const seen = latest.get(key);
    if (!seen || seen.createdAt.getTime() <= r.createdAt.getTime()) latest.set(key, r);
  }
  const settled = new Set<string>();
  for (const [key, r] of latest) {
    if (!r.reversedAt || !(r.reason ?? "").startsWith(START_DATE_CHANGE_REASON)) settled.add(key);
  }
  return settled;
}

async function cashTransactionsByReference(db: Db, companyId: string, referenceType: string) {
  const rows = await db.accountTransaction.findMany({ where: { companyId, referenceType } });
  const map = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (r.referenceId && !map.has(r.referenceId)) map.set(r.referenceId, r);
  return map;
}

/** What is waiting, oldest first; Invoices before the Payments on them. */
async function findPending(db: Db, companyId: string, start: Date): Promise<{ pending: Pending[]; warnings: string[] }> {
  const posted = await postedSources(db, companyId);
  const waiting = (type: string, id: string) => !posted.has(`${type}:${id}`);
  const pending: Pending[] = [];
  const warnings: string[] = [];
  const add = (p: Pending) => {
    if (onOrAfter(p.date, start) && p.source.id && waiting(p.source.type, p.source.id)) pending.push(p);
  };

  // ------------------------------------------------------- Invoices
  const invoices = await db.invoice.findMany({ where: { companyId, isDeleted: false } });
  const liveInvoices = invoices.filter((i) => i.status !== "CANCELLED");
  const invoiceById = new Map(invoices.map((i) => [i.id, i]));
  for (const invoice of liveInvoices) {
    add({
      kind: "INVOICE",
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
  const refunded = await db.financialPayment.count({
    where: { companyId, status: "REFUNDED", paidAt: { gte: start } },
  });
  if (refunded > 0) {
    warnings.push(
      `${refunded} refunded Payment(s) dated after the start were not posted: they moved money in and back out. Check them on the Payments page.`,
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
  for (const payment of payments) {
    const invoice = payment.invoiceId ? invoiceById.get(payment.invoiceId) : undefined;
    const rentShare = splits.get(payment.id)?.RENT ?? storedPaymentCharges(payment)?.RENT ?? payment.amount;
    add({
      kind: "PAYMENT",
      source: { type: JOURNAL_SOURCE.PAYMENT, id: payment.id },
      date: payment.paidAt,
      memo: `Payment ${payment.receiptNumber}${payment.fromSecurityDeposit ? " (from Security Deposit)" : ""}`,
      createdById: payment.recordedById,
      lines: async (tx) => {
        const owner = collectionOf(ownerRowsByPayment.get(payment.id) ?? []);
        const posted = invoice ? await invoicePostedRentSide(tx, companyId, invoice.id) : null;
        return planPaymentJournal({
          amount: payment.amount,
          accountId: payment.accountId,
          fromSecurityDeposit: payment.fromSecurityDeposit,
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
    add({
      kind: "EXPENSE",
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
    warnings.push(
      `${noAccount.length} Expense(s) have no Cash & Bank Account, so no money left any account and they cannot post (${noAccount
        .slice(0, 3)
        .map((e) => e.title)
        .join(", ")}${noAccount.length > 3 ? "…" : ""}). Choose the account they were paid from, or record them as owed to a Supplier.`,
    );
  }

  // ------------------------------------------------------- Transfers
  for (const t of await db.bankDeposit.findMany({ where: { companyId, isDeleted: false } })) {
    if (!t.fromAccountId || t.fromAccountId === t.toAccountId) continue;
    add({
      kind: "TRANSFER",
      source: { type: JOURNAL_SOURCE.TRANSFER, id: t.id },
      date: t.depositedAt,
      memo: `Transfer${t.referenceNumber ? ` ${t.referenceNumber}` : ""}`,
      lines: async () => planTransferJournal(t),
    });
  }

  // ------------------------------------------- Cash & Bank Opening Balances
  for (const a of await db.account.findMany({ where: { companyId, isDeleted: false, ...COMPANY_BOOK } })) {
    if (a.openingBalance == null || !a.openingDate) continue;
    add({
      kind: "CASH_AND_BANK_OPENING",
      source: { type: JOURNAL_SOURCE.CASH_AND_BANK_OPENING, id: a.id },
      date: a.openingDate,
      memo: `Opening Balance: ${a.name}`,
      lines: async () => planCashAndBankOpeningJournal({ accountId: a.id, amount: a.openingBalance ?? 0 }),
    });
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
    add({
      kind: topUp ? "OWNER_TOP_UP" : "OWNER_PAYOUT",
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
      add({
        kind: "OWNER_INVOICE",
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
    add({
      kind: "OWNER_INVOICE_PAYMENT",
      source: { type: JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT, id: p.id },
      date: p.paidAt,
      memo: `Owner Invoice Payment ${p.receiptNumber}${inv ? ` (${inv.invoiceNumber})` : ""}${p.source === "OWNER_BALANCE" ? " from Owner balance" : ""}`,
      createdById: p.recordedById,
      lines: async () => planOwnerInvoicePaymentJournal(p),
    });
  }

  // ------------------------------------------------ Bulk Utility Bills
  const bills = (await db.bulkUtilityBill.findMany({ where: { companyId } })).filter((b) => b.status !== "CANCELLED");
  const billById = new Map(bills.map((b) => [b.id, b]));
  for (const b of bills) {
    add({
      kind: "BULK_UTILITY_BILL",
      source: { type: JOURNAL_SOURCE.BULK_UTILITY_BILL, id: b.id },
      date: b.billDate,
      memo: `Bulk Utility Bill${b.reference ? ` ${b.reference}` : ""}`,
      lines: async () => planBulkUtilityBillJournal(b),
    });
  }
  for (const p of await db.bulkUtilityBillPayment.findMany({ where: { companyId, isCancelled: false } })) {
    const bill = billById.get(p.bulkUtilityBillId);
    if (!bill) continue;
    add({
      kind: "BULK_UTILITY_BILL_PAYMENT",
      source: { type: JOURNAL_SOURCE.BULK_UTILITY_BILL_PAYMENT, id: p.id },
      date: p.paidAt,
      memo: `Bulk Utility Bill payment${p.reference ? ` ${p.reference}` : ""}`,
      createdById: p.recordedById,
      lines: async () => planBulkUtilityBillPaymentJournal({ amount: p.amount, accountId: p.accountId, buildingId: bill.buildingId, supplierId: bill.supplierId }),
    });
  }

  // ------------------------------------------------------ Supplier Bills
  const supplierBills = (await db.supplierBill.findMany({ where: { companyId } })).filter((b) => b.status !== "CANCELLED");
  const supplierBillById = new Map(supplierBills.map((b) => [b.id, b]));
  for (const b of supplierBills) {
    add({
      kind: "SUPPLIER_BILL",
      source: { type: JOURNAL_SOURCE.SUPPLIER_BILL, id: b.id },
      date: b.billDate,
      memo: `Supplier Bill ${b.billNumber}: ${b.description}`,
      createdById: b.createdById,
      lines: async () =>
        planSupplierBillJournal({ totalAmount: b.totalAmount, expenseCategoryId: b.categoryId, buildingId: b.buildingId, unitId: b.unitId, supplierId: b.supplierId }),
    });
  }
  for (const p of await db.supplierPayment.findMany({ where: { companyId, isCancelled: false } })) {
    const bill = p.supplierBillId ? supplierBillById.get(p.supplierBillId) : null;
    if (p.supplierBillId && !bill) continue; // its bill was cancelled
    add({
      kind: "SUPPLIER_PAYMENT",
      source: { type: JOURNAL_SOURCE.SUPPLIER_PAYMENT, id: p.id },
      date: p.paidAt,
      memo: bill ? `Supplier payment — ${bill.billNumber}` : "Supplier payout",
      createdById: p.recordedById,
      lines: async () =>
        planSupplierPaymentJournal({ amount: p.amount, accountId: p.accountId, buildingId: bill?.buildingId ?? null, supplierId: p.supplierId }),
    });
  }

  // ------------------------------------------------ Payroll and advances
  for (const line of await db.payrollLine.findMany({ where: { status: "PAID", payroll: { companyId } } })) {
    if (!line.accountId || !line.paidAt) continue;
    const accountId = line.accountId;
    add({
      kind: "PAYROLL_LINE",
      source: { type: JOURNAL_SOURCE.PAYROLL_LINE, id: line.id },
      date: line.paidAt,
      memo: "Salary",
      lines: async () => planSalaryPaymentJournal({ netAmount: line.netSalary, accountId }),
    });
  }
  const advanceCash = await cashTransactionsByReference(db, companyId, CASH_AND_BANK_REFERENCE.SALARY_ADVANCE);
  for (const a of await db.salaryAdvance.findMany({ where: { companyId, isDeleted: false } })) {
    const cash = advanceCash.get(a.id);
    if (!cash || cash.type !== "DEBIT") continue; // legacy advance with no money out
    add({
      kind: "SALARY_ADVANCE",
      source: { type: JOURNAL_SOURCE.SALARY_ADVANCE, id: a.id },
      date: cash.createdAt,
      memo: "Salary advance",
      lines: async () => planAdvanceDisbursementJournal({ amount: a.amount, accountId: a.accountId }),
    });
  }

  // ---------------------------------------------- Stock and Shop (planned from the record)
  // Planned here, not when posting, so one that moves no money (a $0 cost) is
  // never counted as waiting.
  type Planned = { date: Date; source: JournalSource; memo: string; createdById?: string | null; lines: JournalLineInput[] | null } | null;
  const addPlanned = (kind: CatchUpKind, p: Planned) => {
    if (!p?.lines || !onOrAfter(p.date, start) || !p.source.id || !waiting(p.source.type, p.source.id)) return;
    const lines = p.lines;
    add({ kind, source: p.source, date: p.date, memo: p.memo, createdById: p.createdById, lines: async () => lines });
  };
  for (const batch of await db.stockBatch.findMany({ where: { companyId } })) {
    addPlanned("STOCK", { ...batchPosting(batch), date: batch.receivedAt, createdById: batch.recordedById ?? null });
  }
  for (const u of await db.inventoryUsage.findMany({ where: { companyId } })) {
    if (onOrAfter(u.usedAt, start)) addPlanned("STOCK", await usagePosting(db, companyId, u.id));
  }
  for (const adj of await db.stockAdjustment.findMany({ where: { companyId } })) {
    if (onOrAfter(adj.adjustedAt, start)) addPlanned("STOCK", await adjustmentPosting(db, companyId, adj.id));
  }
  for (const sale of await db.posSale.findMany({ where: { companyId, isDeleted: false } })) {
    if (sale.status !== "VOIDED" && onOrAfter(sale.soldAt, start)) addPlanned("SHOP", await salePosting(db, companyId, sale.id));
  }
  for (const p of await db.posTenantPayment.findMany({ where: { companyId, isDeleted: false } })) {
    addPlanned("SHOP", {
      date: p.paidAt,
      source: { type: JOURNAL_SOURCE.SHOP_ACCOUNT_PAYMENT, id: p.id },
      memo: "Shop Account payment",
      createdById: p.recordedById ?? null,
      lines: planShopAccountPaymentJournal(p),
    });
  }

  // Invoices first (a Payment reads where its Invoice put the rent), then by date.
  const order = (k: CatchUpKind) => (k === "INVOICE" ? 0 : 1);
  pending.sort((a, b) => order(a.kind) - order(b.kind) || a.date.getTime() - b.date.getTime());
  return { pending, warnings };
}

function countByKind(items: { kind: CatchUpKind }[]) {
  const counts: Partial<Record<CatchUpKind, number>> = {};
  for (const i of items) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
  return counts;
}

/** What the catch-up would post now — or with `startOverride` as the start date (read-only). */
export async function previewBooksCatchUp(db: Db, companyId: string, startOverride?: Date): Promise<CatchUpResult> {
  const start = startOverride ?? (await getBooksStartDate(db, companyId));
  if (!start) return { booksStartDate: null, counts: {}, total: 0, failed: [], warnings: [] };
  const { pending, warnings } = await findPending(db, companyId, start);
  return { booksStartDate: start, counts: countByKind(pending), total: pending.length, failed: [], warnings };
}

/**
 * Post every record waiting since the Books Start Date, each in its own
 * transaction, so one bad record never blocks the rest (it is reported).
 */
export async function runBooksCatchUp(
  companyId: string,
  options: {
    db: Db;
    run?: <T>(work: (tx: Db) => Promise<T>) => Promise<T>;
    createdById?: string | null;
    /** Stop after about this long (the rest stays waiting; call again). */
    maxMs?: number;
  },
): Promise<CatchUpResult & { remaining: number }> {
  // One catch-up per Company at a time (on this server): a second click waits
  // for the first instead of racing it into write conflicts.
  const running = RUNNING.get(companyId);
  if (running) await running.catch(() => undefined);
  const work = runCatchUp(companyId, options);
  RUNNING.set(companyId, work);
  try {
    return await work;
  } finally {
    if (RUNNING.get(companyId) === work) RUNNING.delete(companyId);
  }
}

const RUNNING = new Map<string, Promise<unknown>>();
const LAST_STARTED = new Map<string, number>();
const BACKGROUND = new Set<string>();

/** Is a catch-up posting for this Company right now (on this server)? */
export const isBooksCatchUpRunning = (companyId: string) => RUNNING.has(companyId) || BACKGROUND.has(companyId);

/**
 * Keep the books up to date without anyone pressing a button: when records
 * are waiting, post them in the background (in rounds, until none are left
 * or a round makes no progress). Returns at once; never throws.
 */
export function startBackgroundCatchUp(companyId: string, db: Db, options: { minIntervalMs?: number } = {}): boolean {
  // One background job per Company for its whole run (re-post + catch-up rounds):
  // the page asks every few seconds, and must not start another.
  if (BACKGROUND.has(companyId) || RUNNING.has(companyId)) return true;
  const last = LAST_STARTED.get(companyId) ?? 0;
  if (options.minIntervalMs && Date.now() - last < options.minIntervalMs) return false;
  LAST_STARTED.set(companyId, Date.now());
  BACKGROUND.add(companyId);
  void (async () => {
    try {
      // Invoices carrying a Supplier's utility share are re-posted once (and after a Provider's Supplier changes).
      const reposted = await repostSupplierUtilities(companyId, { db });
      if (reposted.invoices || reposted.payments || reposted.failed) {
        logger.info(`Supplier utility re-post for ${companyId}: ${reposted.invoices} Invoice(s), ${reposted.payments} Payment(s), ${reposted.failed} failed`);
      }
      for (let round = 0; round < 50; round++) {
        const out = await runBooksCatchUp(companyId, { db, maxMs: 60_000 });
        if (!out.remaining || !(out.total || out.failed.length)) break;
      }
    } catch (err) {
      logger.error(`Books catch-up (background) for ${companyId} stopped:`, err);
      await raisePostingFailure({
        companyId,
        operation: POSTING_FAILURE_OPERATION.CATCH_UP_BACKGROUND,
        sourceType: "BOOKS_CATCH_UP",
        sourceId: null,
        error: err,
        db,
      });
    } finally {
      BACKGROUND.delete(companyId);
    }
  })();
  return true;
}

async function runCatchUp(
  companyId: string,
  options: Parameters<typeof runBooksCatchUp>[1],
): Promise<CatchUpResult & { remaining: number }> {
  const { db } = options;
  const run = options.run ?? (<T>(work: (tx: Db) => Promise<T>) => withCashAndBankTransaction(work));
  const start = await getBooksStartDate(db, companyId);
  if (!start) return { booksStartDate: null, counts: {}, total: 0, failed: [], warnings: [], remaining: 0 };
  await ensureChartOfAccounts(db, companyId);
  const { pending, warnings } = await findPending(db, companyId, start);
  const done: Pending[] = [];
  const failed: CatchUpResult["failed"] = [];
  const startedAt = Date.now();
  let processed = 0;
  for (const item of pending) {
    if (options.maxMs && Date.now() - startedAt > options.maxMs) break;
    processed += 1;
    try {
      const posted = await run(async (tx) => {
        const lines = await item.lines(tx);
        if (!lines) return false; // moves no money
        const result = await postJournalEntry(tx, {
          companyId,
          date: item.date,
          source: item.source,
          memo: item.memo,
          lines,
          createdById: item.createdById ?? options.createdById ?? null,
        });
        return result.status === "POSTED";
      });
      if (posted) done.push(item);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      logger.error(`Books catch-up: ${item.source.type} ${item.source.id} could not be posted: ${error}`);
      failed.push({ kind: item.kind, id: item.source.id ?? "", error });
      await raisePostingFailure({
        companyId,
        operation: POSTING_FAILURE_OPERATION.CATCH_UP,
        sourceType: item.source.type,
        sourceId: item.source.id ?? null,
        error: err,
        db,
      });
    }
  }
  return {
    booksStartDate: start,
    counts: countByKind(done),
    total: done.length,
    failed,
    warnings,
    remaining: pending.length - processed,
  };
}
