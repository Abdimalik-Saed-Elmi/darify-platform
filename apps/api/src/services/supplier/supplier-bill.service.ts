import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { companyCurrency } from "@/services/company-currency";
import { formatMoney } from "@/utils/money";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE, moneyIn, moneyOut } from "@/services/financial/cash-and-bank-rules";
import { assertBooksOpenFor, findActiveJournalEntry, postJournalEntry, reverseJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { JournalRuleError, roundMoney } from "@/services/books/journal-rules";
import { planSupplierBillJournal, planSupplierPaymentJournal } from "@/services/books/utility-posting-plans";
import { bulkBillTotals, isBulkBillOverdue } from "@/services/utility/bulk-utility-bill-rules";
import {
  allocatePaymentsChronologically,
  invoiceChargeAmounts,
  type UtilityChargeType,
} from "@/services/financial/charges";
import {
  nextSupplierBillNumber,
  planSupplierBill,
  planSupplierPayment,
  planSupplierPayout,
  SupplierRuleError,
  supplierTotals,
} from "./supplier-rules";

/**
 * What a Company owes its Suppliers and pays them (Owed to Suppliers).
 *
 *   Supplier Bill     Dr <Expense Category>  / Cr Owed to Suppliers
 *   Payment           Dr Owed to Suppliers   / Cr Cash & Bank (money out)
 *
 * The `…Tx` writers run inside the caller's `withCashAndBankTransaction`: the
 * record, its cash and its Journal Entry commit together or not at all.
 * Bulk Utility Bills from the same Supplier are read alongside, so a profile
 * shows everything the Company owes it.
 */

type Db = Prisma.TransactionClient;

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

// ------------------------------------------------------------------ writers

export async function createSupplierBillTx(
  tx: Db,
  input: {
    companyId: string;
    supplierId: string;
    bill: Parameters<typeof planSupplierBill>[0];
    createdById?: string | null;
    now?: Date;
  },
) {
  const { companyId } = input;
  const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, companyId } });
  if (!supplier) throw new SupplierRuleError("Supplier not found");
  const plan = planSupplierBill(input.bill, input.now);
  const category = await tx.expenseCategory.findFirst({ where: { id: plan.categoryId, companyId, isDeleted: false } });
  if (!category) throw new SupplierRuleError("Expense Category not found");
  if (plan.buildingId) {
    const building = await tx.building.findFirst({ where: { id: plan.buildingId, companyId, isDeleted: false } });
    if (!building) throw new SupplierRuleError("Building not found");
  }
  if (plan.unitId) {
    const unit = await tx.unit.findFirst({ where: { id: plan.unitId, companyId } });
    if (!unit) throw new SupplierRuleError("Unit not found");
    if (plan.buildingId && unit.buildingId !== plan.buildingId) {
      throw new SupplierRuleError("The Unit is not in the chosen Building");
    }
  }
  await assertBooksOpenFor(tx, companyId, plan.billDate, "The bill date");

  const numbers = await tx.supplierBill.findMany({ where: { companyId }, select: { billNumber: true } });
  const billNumber = nextSupplierBillNumber(numbers.map((n) => n.billNumber));
  const bill = await tx.supplierBill.create({
    data: {
      companyId,
      supplierId: supplier.id,
      billNumber,
      reference: plan.reference,
      description: plan.description,
      billDate: plan.billDate,
      dueDate: plan.dueDate,
      totalAmount: plan.totalAmount,
      paidAmount: 0,
      balance: plan.totalAmount,
      status: "UNPAID",
      notes: plan.notes,
      categoryId: category.id,
      buildingId: plan.buildingId,
      unitId: plan.unitId,
      createdById: input.createdById ?? null,
    },
  });
  const lines = planSupplierBillJournal({
    totalAmount: plan.totalAmount,
    expenseCategoryId: category.id,
    buildingId: plan.buildingId,
    unitId: plan.unitId,
    supplierId: supplier.id,
  });
  if (lines) {
    await postJournalEntry(tx, {
      companyId,
      date: plan.billDate,
      source: { type: JOURNAL_SOURCE.SUPPLIER_BILL, id: bill.id },
      memo: `Supplier Bill ${billNumber}: ${supplier.name} — ${plan.description}`,
      lines,
      createdById: input.createdById,
    });
  }
  return bill;
}

/** Re-derive paid / balance / status from the bill's active payments. */
async function recomputeSupplierBill(tx: Db, billId: string) {
  const bill = await tx.supplierBill.findUniqueOrThrow({ where: { id: billId } });
  const payments = await tx.supplierPayment.findMany({ where: { supplierBillId: billId, isCancelled: false } });
  const totals = bulkBillTotals({ totalAmount: bill.totalAmount, cancelled: bill.status === "CANCELLED" }, payments);
  return tx.supplierBill.update({ where: { id: billId }, data: totals });
}

export async function recordSupplierPaymentTx(
  tx: Db,
  input: {
    companyId: string;
    billId: string;
    amount: unknown;
    accountId?: string | null;
    paymentMethodId?: string | null;
    paidAt?: Date | null;
    reference?: string | null;
    notes?: string | null;
    recordedById?: string | null;
    now?: Date;
  },
) {
  const { companyId } = input;
  const bill = await tx.supplierBill.findFirst({ where: { id: input.billId, companyId } });
  if (!bill) throw new SupplierRuleError("Supplier Bill not found");
  const paidAt = input.paidAt ?? input.now ?? new Date();
  if (Number.isNaN(paidAt.getTime())) throw new SupplierRuleError("Payment date is invalid");
  if (paidAt.getTime() < bill.billDate.getTime() - 86_400_000) {
    throw new SupplierRuleError("A bill cannot be paid before its bill date");
  }
  await assertBooksOpenFor(tx, companyId, paidAt, "The payment date");
  const currency = await companyCurrency(companyId, tx);
  const plan = planSupplierPayment(bill, input, (n) => formatMoney(n, currency));
  if (input.paymentMethodId) {
    const method = await tx.paymentMethod.findFirst({ where: { id: input.paymentMethodId, companyId, isDeleted: false } });
    if (!method) throw new SupplierRuleError("Payment method not found");
  }
  const supplier = await tx.supplier.findFirst({ where: { id: bill.supplierId } });
  const label = `${supplier?.name ?? "Supplier"} — ${bill.billNumber}`;

  const payment = await tx.supplierPayment.create({
    data: {
      companyId,
      supplierId: bill.supplierId,
      supplierBillId: bill.id,
      accountId: input.accountId!,
      paymentMethodId: input.paymentMethodId || null,
      amount: plan.amount,
      paidAt,
      reference: input.reference?.trim() || null,
      notes: input.notes?.trim() || null,
      billBalanceAfter: plan.balanceAfter,
      isCancelled: false,
      recordedById: input.recordedById ?? null,
    },
  });
  const posted = await postCashAndBank(tx, {
    companyId,
    entries: moneyOut(input.accountId!, plan.amount),
    description: `Supplier payment: ${label}`,
    referenceType: CASH_AND_BANK_REFERENCE.SUPPLIER_PAYMENT,
    referenceId: payment.id,
    requireFunds: true,
    requireActive: true,
  });
  await tx.supplierPayment.update({
    where: { id: payment.id },
    data: { cashAndBankTransactionId: posted[0]?.transactionId ?? null },
  });
  const lines = planSupplierPaymentJournal({ amount: plan.amount, accountId: input.accountId!, buildingId: bill.buildingId, supplierId: bill.supplierId });
  if (lines) {
    await postJournalEntry(tx, {
      companyId,
      date: paidAt,
      source: { type: JOURNAL_SOURCE.SUPPLIER_PAYMENT, id: payment.id },
      memo: `Supplier payment: ${label}`,
      lines,
      createdById: input.recordedById,
    });
  }
  await recomputeSupplierBill(tx, bill.id);
  return payment;
}

/**
 * Inside the transaction, before what is payable is read: write the Supplier's own row (as `lockShopAccount` writes
 * the Tenant's), so that two payouts of one Supplier conflict even when they are paid from two Cash & Bank Accounts
 * and share no other row. On PostgreSQL the UPDATE takes the row lock, and the later of two REPEATABLE READ
 * transactions fails with a serialization error; on MongoDB the second writer of the document gets a write conflict.
 * Either way `withCashAndBankTransaction` re-runs it on a fresh read, which sees the payout the first committed.
 * Only `updatedAt` changes.
 */
async function lockSupplier(tx: Db, supplierId: string): Promise<void> {
  await tx.supplier.update({ where: { id: supplierId }, data: { updatedAt: new Date() } });
}

/**
 * A Supplier Payout: paying a Supplier what Tenants paid for its utility
 * (Owed to Suppliers down, money out of a Cash & Bank Account). Never more
 * than the Supplier is owed for utilities right now, read under the
 * Supplier's lock in this transaction.
 */
export async function recordSupplierPayoutTx(
  tx: Db,
  input: {
    companyId: string;
    supplierId: string;
    amount: unknown;
    accountId?: string | null;
    paymentMethodId?: string | null;
    paidAt?: Date | null;
    reference?: string | null;
    notes?: string | null;
    recordedById?: string | null;
    now?: Date;
  },
) {
  const { companyId } = input;
  const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, companyId } });
  if (!supplier) throw new SupplierRuleError("Supplier not found");
  const paidAt = input.paidAt ?? input.now ?? new Date();
  if (Number.isNaN(paidAt.getTime())) throw new SupplierRuleError("Payment date is invalid");
  await assertBooksOpenFor(tx, companyId, paidAt, "The payment date");
  await lockSupplier(tx, supplier.id);
  const owed = await supplierLedgerBalances(tx, companyId, supplier.id);
  const currency = await companyCurrency(companyId, tx);
  // Paid out of what its utility share collected (bills are paid on their own).
  const plan = planSupplierPayout(owed.utilityPayable, input, (n) => formatMoney(n, currency));
  if (input.paymentMethodId) {
    const method = await tx.paymentMethod.findFirst({ where: { id: input.paymentMethodId, companyId, isDeleted: false } });
    if (!method) throw new SupplierRuleError("Payment method not found");
  }
  const payment = await tx.supplierPayment.create({
    data: {
      companyId,
      supplierId: supplier.id,
      supplierBillId: null,
      accountId: input.accountId!,
      paymentMethodId: input.paymentMethodId || null,
      amount: plan.amount,
      paidAt,
      reference: input.reference?.trim() || null,
      notes: input.notes?.trim() || null,
      billBalanceAfter: null,
      isCancelled: false,
      recordedById: input.recordedById ?? null,
    },
  });
  const posted = await postCashAndBank(tx, {
    companyId,
    entries: moneyOut(input.accountId!, plan.amount),
    description: `Supplier payout: ${supplier.name}`,
    referenceType: CASH_AND_BANK_REFERENCE.SUPPLIER_PAYMENT,
    referenceId: payment.id,
    requireFunds: true,
    requireActive: true,
  });
  await tx.supplierPayment.update({ where: { id: payment.id }, data: { cashAndBankTransactionId: posted[0]?.transactionId ?? null } });
  const lines = planSupplierPaymentJournal({ amount: plan.amount, accountId: input.accountId!, supplierId: supplier.id });
  if (lines) {
    await postJournalEntry(tx, {
      companyId,
      date: paidAt,
      source: { type: JOURNAL_SOURCE.SUPPLIER_PAYMENT, id: payment.id },
      memo: `Supplier payout: ${supplier.name}`,
      lines,
      createdById: input.recordedById,
    });
  }
  return payment;
}

export const recordSupplierPayout = (input: Parameters<typeof recordSupplierPayoutTx>[1]) =>
  withCashAndBankTransaction((tx) => recordSupplierPayoutTx(tx, input));

/** Owed to Suppliers and Uncollected Supplier Utility per Supplier, from the books. */
async function suppliersLedgerTotals(db: Db, companyId: string, supplierIds: string[]) {
  const out = new Map<string, { owed: number; uncollected: number }>();
  if (!supplierIds.length) return out;
  const accounts = await db.ledgerAccount.findMany({
    where: { companyId, systemKey: { in: ["OWED_TO_UTILITY_PROVIDERS", "UNCOLLECTED_SUPPLIER_UTILITY"] } },
    select: { id: true, systemKey: true },
  });
  const lines = await db.journalLine.findMany({
    where: { companyId, supplierId: { in: supplierIds }, ledgerAccountId: { in: accounts.map((x) => x.id) } },
    select: { supplierId: true, ledgerAccountId: true, debit: true, credit: true },
  });
  const owedId = accounts.find((x) => x.systemKey === "OWED_TO_UTILITY_PROVIDERS")?.id;
  for (const l of lines) {
    if (!l.supplierId) continue;
    const r = out.get(l.supplierId) ?? { owed: 0, uncollected: 0 };
    if (l.ledgerAccountId === owedId) r.owed = roundMoney(r.owed + l.credit - l.debit);
    else r.uncollected = roundMoney(r.uncollected + l.credit - l.debit);
    out.set(l.supplierId, r);
  }
  return out;
}

/**
 * A Supplier's balances in the books (journal lines carrying its id):
 * Uncollected Supplier Utility (its share on unpaid Invoices) and Owed to
 * Suppliers (all it is owed) — of which `utilityPayable` is what its utility
 * share collected less payouts, i.e. what can be paid out now.
 */
export async function supplierLedgerBalances(db: Db, companyId: string, supplierId: string) {
  const accounts = await db.ledgerAccount.findMany({
    where: { companyId, systemKey: { in: ["OWED_TO_UTILITY_PROVIDERS", "UNCOLLECTED_SUPPLIER_UTILITY"] } },
    select: { id: true, systemKey: true },
  });
  const idOf = (k: string) => accounts.find((a) => a.systemKey === k)?.id;
  const lines = await db.journalLine.findMany({
    where: { companyId, supplierId, ledgerAccountId: { in: accounts.map((a) => a.id) } },
    select: { ledgerAccountId: true, debit: true, credit: true, journalEntryId: true },
  });
  const net = (id: string | undefined) =>
    roundMoney(lines.filter((l) => l.ledgerAccountId === id).reduce((s, l) => s + l.credit - l.debit, 0));
  const owed = net(idOf("OWED_TO_UTILITY_PROVIDERS"));
  const openBills = roundMoney(
    (await db.supplierBill.findMany({ where: { companyId, supplierId, status: { not: "CANCELLED" } }, select: { balance: true } })).reduce(
      (s, b) => s + b.balance,
      0,
    ) +
      (await db.bulkUtilityBill.findMany({ where: { companyId, supplierId, status: { not: "CANCELLED" } }, select: { balance: true } })).reduce(
        (s, b) => s + b.balance,
        0,
      ),
  );
  return {
    uncollected: net(idOf("UNCOLLECTED_SUPPLIER_UTILITY")),
    owed,
    openBills,
    // Not clamped at zero, so a payout reads the figure as it is; the Supplier profile clamps it for display only.
    utilityPayable: roundMoney(owed - openBills),
  };
}

/**
 * The utility share alone that is still unpaid to a Supplier: what Tenants' Payments collected for it less the Supplier
 * Payouts of it, reversals included. Its Supplier Bills and Bulk Utility Bills, and what was paid on them, are left out:
 * a bill from before the Books Start Date is in the Opening Balances without the Supplier's id, so `utilityPayable`
 * (all it is owed less its open bills) is too low by it.
 */
async function utilityShareUnpaid(db: Db, companyId: string, supplierId: string): Promise<number> {
  const owedAccount = await db.ledgerAccount.findFirst({ where: { companyId, systemKey: "OWED_TO_UTILITY_PROVIDERS" }, select: { id: true } });
  if (!owedAccount) return 0;
  const lines = await db.journalLine.findMany({
    where: { companyId, supplierId, ledgerAccountId: owedAccount.id },
    select: { debit: true, credit: true, journalEntry: { select: { sourceType: true, sourceId: true } } },
  });
  const payments = await db.supplierPayment.findMany({ where: { companyId, supplierId }, select: { id: true, supplierBillId: true } });
  const payouts = new Set(payments.filter((p) => !p.supplierBillId).map((p) => p.id));
  return roundMoney(
    lines
      .filter(({ journalEntry: e }) => e.sourceType === JOURNAL_SOURCE.PAYMENT || (e.sourceType === JOURNAL_SOURCE.SUPPLIER_PAYMENT && !!e.sourceId && payouts.has(e.sourceId)))
      .reduce((s, l) => s + l.credit - l.debit, 0),
  );
}

/** A tenant Payment's reversal refused because its utility share is paid out. `share` says only that, for a caller that adds what to do. */
export class UtilitySharePaidOutError extends JournalRuleError {
  constructor(readonly share: string) {
    super(`${share} The payment cannot be refunded, reversed or cancelled.`);
    this.name = "UtilitySharePaidOutError";
  }
}

/** Each Supplier's utility share in a tenant Payment's active Journal Entry, by Supplier id (ascending). */
async function paymentUtilityShares(db: Db, companyId: string, paymentId: string): Promise<Array<[string, number]>> {
  const entry = await findActiveJournalEntry(db, companyId, { type: JOURNAL_SOURCE.PAYMENT, id: paymentId });
  if (!entry) return [];
  const owedAccount = await db.ledgerAccount.findFirst({ where: { companyId, systemKey: "OWED_TO_UTILITY_PROVIDERS" }, select: { id: true } });
  if (!owedAccount) return [];
  const lines = await db.journalLine.findMany({
    where: { journalEntryId: entry.id, ledgerAccountId: owedAccount.id },
    select: { supplierId: true, debit: true, credit: true },
  });
  const shares = new Map<string, number>();
  for (const l of lines) if (l.supplierId) shares.set(l.supplierId, roundMoney((shares.get(l.supplierId) ?? 0) + l.credit - l.debit));
  return [...shares].filter(([, share]) => share > 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * THE UTILITY SHARE ALREADY PAID TO THE SUPPLIER (the owner, 21 December 2026). Cancelling, deleting or refunding a
 * tenant Payment reverses its Journal Entry, and with it the utility share that entry made payable to each Supplier
 * (`planPaymentJournal`). Where that share has already gone out in a Supplier Payout, the reversal would leave the
 * Supplier holding money it is no longer owed. So the reversal is refused, and nothing is written: no record of the
 * Supplier owing it back.
 *
 * The rule is on the utility share still unpaid afterwards (`utilityShareUnpaid`): it must stay at or above zero. A
 * refund is allowed while enough of the Supplier's utility share is still unpaid to cover the Payment's.
 *
 * Called inside the caller's transaction and before its first write. Each Supplier is locked (`lockSupplier`, as a
 * payout locks it) before what is unpaid is read, Suppliers in ascending id order. The lock order is the same as the
 * payout's: the Supplier, then the Cash & Bank Account, then (#275) the Owner. `lock: false` reads without locking, for
 * a refusal asked for before a payment rail is asked to return the money; the locked call inside the transaction still
 * decides.
 */
export async function assertPaymentUtilityShareUnpaid(
  tx: Db,
  input: { companyId: string; paymentId: string; lock?: boolean },
): Promise<void> {
  const { companyId } = input;
  for (const [supplierId, share] of await paymentUtilityShares(tx, companyId, input.paymentId)) {
    if (input.lock !== false) await lockSupplier(tx, supplierId);
    const left = await utilityShareUnpaid(tx, companyId, supplierId);
    if (roundMoney(left - share) >= 0) continue;
    const supplier = await tx.supplier.findFirst({ where: { id: supplierId, companyId }, select: { name: true } });
    const currency = await companyCurrency(companyId, tx);
    const unpaid = roundMoney(Math.max(0, left));
    throw new UtilitySharePaidOutError(
      `The utility share of this payment has already been paid to the supplier${supplier ? ` ${supplier.name}` : ""}: ` +
        `${formatMoney(share, currency)} was collected for it, and ${unpaid > 0 ? `only ${formatMoney(unpaid, currency)}` : "none of it"} is still unpaid.`,
    );
  }
}

export async function cancelSupplierPaymentTx(
  tx: Db,
  input: { companyId: string; paymentId: string; reason: string; userId?: string | null; now?: Date },
) {
  const reason = (input.reason ?? "").trim();
  if (!reason) throw new SupplierRuleError("A reason is required to cancel");
  const payment = await tx.supplierPayment.findFirst({ where: { id: input.paymentId, companyId: input.companyId } });
  if (!payment) throw new SupplierRuleError("Payment not found");
  if (payment.isCancelled) throw new SupplierRuleError("This payment is already cancelled");
  await assertBooksOpenFor(tx, input.companyId, payment.paidAt, "This payment");
  const updated = await tx.supplierPayment.updateMany({
    where: { id: payment.id, isCancelled: false },
    data: { isCancelled: true, cancelledAt: input.now ?? new Date(), cancelReason: reason, cancelledById: input.userId ?? null },
  });
  if (updated.count === 0) throw new SupplierRuleError("This payment is already cancelled");
  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: moneyIn(payment.accountId, payment.amount),
    description: `Supplier payment cancelled: ${reason}`,
    referenceType: CASH_AND_BANK_REFERENCE.SUPPLIER_PAYMENT_CANCEL,
    referenceId: payment.id,
  });
  await reverseJournalEntry(tx, {
    companyId: input.companyId,
    source: { type: JOURNAL_SOURCE.SUPPLIER_PAYMENT, id: payment.id },
    reason,
    createdById: input.userId,
    now: input.now,
  });
  if (payment.supplierBillId) await recomputeSupplierBill(tx, payment.supplierBillId);
  return { ...payment, isCancelled: true, cancelReason: reason };
}

export async function cancelSupplierBillTx(
  tx: Db,
  input: { companyId: string; billId: string; reason: string; userId?: string | null; now?: Date },
) {
  const reason = (input.reason ?? "").trim();
  if (!reason) throw new SupplierRuleError("A reason is required to cancel");
  const bill = await tx.supplierBill.findFirst({ where: { id: input.billId, companyId: input.companyId } });
  if (!bill) throw new SupplierRuleError("Supplier Bill not found");
  if (bill.status === "CANCELLED") throw new SupplierRuleError("This bill is already cancelled");
  const active = await tx.supplierPayment.count({ where: { supplierBillId: bill.id, isCancelled: false } });
  if (active > 0) throw new SupplierRuleError("This bill has payments. Cancel its payments first.");
  await assertBooksOpenFor(tx, input.companyId, bill.billDate, "This bill");
  const cancelled = await tx.supplierBill.update({
    where: { id: bill.id },
    data: {
      status: "CANCELLED",
      balance: 0,
      cancelReason: reason,
      cancelledAt: input.now ?? new Date(),
      cancelledById: input.userId ?? null,
    },
  });
  await reverseJournalEntry(tx, {
    companyId: input.companyId,
    source: { type: JOURNAL_SOURCE.SUPPLIER_BILL, id: bill.id },
    reason,
    createdById: input.userId,
    now: input.now,
  });
  return cancelled;
}

// --------------------------------------------------------- own transaction

export const createSupplierBill = (input: Parameters<typeof createSupplierBillTx>[1]) =>
  withCashAndBankTransaction(async (tx) => {
    try {
      return await createSupplierBillTx(tx, input);
    } catch (err) {
      // Two bills numbered at the same moment: the transaction retries with the next number.
      if (isUniqueViolation(err)) throw Object.assign(new Error("Write conflict"), { code: "P2034" });
      throw err;
    }
  });

export const recordSupplierPayment = (input: Parameters<typeof recordSupplierPaymentTx>[1]) =>
  withCashAndBankTransaction((tx) => recordSupplierPaymentTx(tx, input));

export const cancelSupplierPayment = (input: Parameters<typeof cancelSupplierPaymentTx>[1]) =>
  withCashAndBankTransaction((tx) => cancelSupplierPaymentTx(tx, input));

export const cancelSupplierBill = (input: Parameters<typeof cancelSupplierBillTx>[1]) =>
  withCashAndBankTransaction((tx) => cancelSupplierBillTx(tx, input));

// ------------------------------------------------------------------- reads

const UTILITY_LABEL: Record<string, string> = { ELECTRICITY: "Electricity", WATER: "Water", WASTE: "Waste" };

/** Everything owed to, paid to and bought from each Supplier (read with any client). */
async function supplierActivity(db: Db, companyId: string, supplierIds?: string[]) {
  const scope = supplierIds ? { supplierId: { in: supplierIds } } : { supplierId: { not: null } };
  const [bills, payments, bulkBills, expenses, stockIns] = await Promise.all([
    db.supplierBill.findMany({ where: { companyId, ...(supplierIds ? { supplierId: { in: supplierIds } } : {}) } }),
    db.supplierPayment.findMany({
      where: { companyId, isCancelled: false, ...(supplierIds ? { supplierId: { in: supplierIds } } : {}) },
    }),
    db.bulkUtilityBill.findMany({ where: { companyId, ...scope } }),
    db.expense.findMany({ where: { companyId, ...scope } }),
    db.stockBatch.findMany({ where: { companyId, source: "STOCK_IN", ...scope } }),
  ]);
  const bulkPayments = bulkBills.length
    ? await db.bulkUtilityBillPayment.findMany({
        where: { companyId, isCancelled: false, bulkUtilityBillId: { in: bulkBills.map((b) => b.id) } },
      })
    : [];
  return {
    bills,
    payments,
    bulkBills,
    bulkPayments,
    expenses: expenses.filter((e) => !e.cancelledAt),
    stockIns,
  };
}

/** Suppliers with what is owed and paid, for the Suppliers page. */
export async function listSupplierAccounts(
  companyId: string,
  options: { includeInactive?: boolean } = {},
  now = new Date(),
  db: Db = prisma as unknown as Db,
) {
  const suppliers = await db.supplier.findMany({
    where: { companyId, ...(options.includeInactive ? {} : { isActive: true }) },
    orderBy: { name: "asc" },
  });
  const a = await supplierActivity(db, companyId, suppliers.map((s) => s.id));
  const bulkSupplier = new Map(a.bulkBills.map((b) => [b.id, b.supplierId]));
  const ledger = await suppliersLedgerTotals(db, companyId, suppliers.map((s) => s.id));
  const rows = suppliers.map((s) => {
    const bills = [
      ...a.bills.filter((b) => b.supplierId === s.id),
      ...a.bulkBills.filter((b) => b.supplierId === s.id),
    ];
    const payments = [
      ...a.payments.filter((p) => p.supplierId === s.id),
      ...a.bulkPayments.filter((p) => bulkSupplier.get(p.bulkUtilityBillId) === s.id),
    ];
    const paidAtPurchase =
      a.expenses.filter((e) => e.supplierId === s.id).reduce((t, e) => t + e.amount, 0) +
      a.stockIns.filter((b) => b.supplierId === s.id).reduce((t, b) => t + (b.totalCost ?? 0), 0);
    const lastActivity = [...bills.map((b) => b.billDate), ...payments.map((p) => p.paidAt)].sort((x, y) => y.getTime() - x.getTime())[0] ?? null;
    const totals = supplierTotals({ bills, payments, paidAtPurchase, now });
    const fromBooks = ledger.get(s.id) ?? { owed: 0, uncollected: 0 };
    // Owed now comes from the books: open bills plus its utility share collected, less payouts.
    return { ...s, totals: { ...totals, outstanding: fromBooks.owed, uncollected: fromBooks.uncollected }, lastActivity };
  });
  const sum = (k: "billed" | "paid" | "outstanding" | "overdue") => roundMoney(rows.reduce((t, r) => t + r.totals[k], 0));
  return {
    rows,
    summary: {
      suppliers: rows.length,
      billed: sum("billed"),
      paid: sum("paid"),
      outstanding: sum("outstanding"),
      overdue: sum("overdue"),
      owingSuppliers: rows.filter((r) => r.totals.outstanding > 0).length,
    },
  };
}

export type StatementLine = {
  id: string;
  kind: "BILL" | "UTILITY_BILL" | "PAYMENT" | "UTILITY_PAYMENT";
  date: Date;
  label: string;
  detail: string | null;
  /** Owed more (a bill) or less (a payment). */
  charge: number;
  payment: number;
  balance: number;
};

/** One Supplier's profile: totals, open and past bills, payments, purchases paid at once, and its statement. */
export async function getSupplierProfile(
  companyId: string,
  supplierId: string,
  now = new Date(),
  db: Db = prisma as unknown as Db,
) {
  const supplier = await db.supplier.findFirst({ where: { id: supplierId, companyId } });
  if (!supplier) throw new SupplierRuleError("Supplier not found");
  const a = await supplierActivity(db, companyId, [supplierId]);
  const [categories, buildings, accounts, providers] = await Promise.all([
    db.expenseCategory.findMany({ where: { companyId }, select: { id: true, name: true } }),
    db.building.findMany({ where: { companyId }, select: { id: true, name: true } }),
    db.account.findMany({ where: { companyId }, select: { id: true, name: true } }),
    db.utilityCompany.findMany({ where: { parentCompanyId: companyId }, select: { id: true, name: true } }),
  ]);
  const nameOf = (list: { id: string; name: string }[], id: string | null | undefined) => (id ? list.find((x) => x.id === id)?.name ?? null : null);

  const bills = [
    ...a.bills.map((b) => ({
      id: b.id,
      kind: "BILL" as const,
      number: b.billNumber,
      reference: b.reference,
      description: b.description,
      category: nameOf(categories, b.categoryId),
      building: nameOf(buildings, b.buildingId),
      billDate: b.billDate,
      dueDate: b.dueDate,
      totalAmount: b.totalAmount,
      paidAmount: b.paidAmount,
      balance: b.balance,
      status: b.status,
      overdue: isBulkBillOverdue(b, now),
      cancelReason: b.cancelReason,
    })),
    ...a.bulkBills.map((b) => ({
      id: b.id,
      kind: "UTILITY_BILL" as const,
      number: b.reference ?? `${UTILITY_LABEL[b.utilityType] ?? b.utilityType} ${b.periodStart.toISOString().slice(0, 7)}`,
      reference: b.reference,
      description: `${UTILITY_LABEL[b.utilityType] ?? b.utilityType} bulk bill · ${nameOf(providers, b.utilityCompanyId) ?? "Utility Provider"}`,
      category: "Service Purchases",
      building: nameOf(buildings, b.buildingId),
      billDate: b.billDate,
      dueDate: b.dueDate,
      totalAmount: b.totalAmount,
      paidAmount: b.paidAmount,
      balance: b.balance,
      status: b.status,
      overdue: isBulkBillOverdue(b, now),
      cancelReason: b.cancelReason,
    })),
  ].sort((x, y) => y.billDate.getTime() - x.billDate.getTime());

  const billNumber = new Map(bills.map((b) => [b.id, b.number]));
  const allPayments = await Promise.all([
    db.supplierPayment.findMany({ where: { companyId, supplierId } }),
    a.bulkBills.length
      ? db.bulkUtilityBillPayment.findMany({ where: { companyId, bulkUtilityBillId: { in: a.bulkBills.map((b) => b.id) } } })
      : Promise.resolve([]),
  ]);
  const payments = [
    ...allPayments[0].map((p) => ({
      id: p.id,
      kind: "PAYMENT" as const,
      billId: p.supplierBillId ?? null,
      billNumber: p.supplierBillId ? billNumber.get(p.supplierBillId) ?? null : "Payout",
      paidAt: p.paidAt,
      amount: p.amount,
      account: nameOf(accounts, p.accountId),
      reference: p.reference,
      isCancelled: p.isCancelled,
      cancelReason: p.cancelReason,
    })),
    ...allPayments[1].map((p) => ({
      id: p.id,
      kind: "UTILITY_PAYMENT" as const,
      billId: p.bulkUtilityBillId,
      billNumber: billNumber.get(p.bulkUtilityBillId) ?? null,
      paidAt: p.paidAt,
      amount: p.amount,
      account: nameOf(accounts, p.accountId),
      reference: p.reference,
      isCancelled: p.isCancelled,
      cancelReason: p.cancelReason,
    })),
  ].sort((x, y) => y.paidAt.getTime() - x.paidAt.getTime());

  const purchases = [
    ...a.expenses.map((e) => ({
      id: e.id,
      kind: "EXPENSE" as const,
      date: e.expenseDate ?? e.createdAt,
      label: e.title,
      amount: e.amount,
      account: nameOf(accounts, e.accountId),
    })),
    ...a.stockIns.map((b) => ({
      id: b.id,
      kind: "STOCK_IN" as const,
      date: b.receivedAt,
      label: `Stock In (${b.itemKind === "SUPPLY" ? "Supply" : "Shop Product"})`,
      amount: b.totalCost ?? 0,
      account: nameOf(accounts, b.paidFromAccountId),
    })),
  ].sort((x, y) => y.date.getTime() - x.date.getTime());

  // Statement: bills add to what is owed, payments take it off, oldest first.
  const events = [
    ...bills
      .filter((b) => b.status !== "CANCELLED")
      .map((b) => ({ id: b.id, kind: b.kind, date: b.billDate, label: b.number, detail: b.description, charge: b.totalAmount, payment: 0 })),
    ...payments
      .filter((p) => !p.isCancelled)
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        date: p.paidAt,
        label: p.billNumber ? `Payment · ${p.billNumber}` : "Payment",
        detail: p.account ? `From ${p.account}` : null,
        charge: 0,
        payment: p.amount,
      })),
  ].sort((x, y) => x.date.getTime() - y.date.getTime() || y.charge - x.charge);
  let running = 0;
  const statement: StatementLine[] = events.map((e) => {
    running = roundMoney(running + e.charge - e.payment);
    return { ...e, balance: running };
  });

  // In-house Utility Providers this Supplier supplies: what was sold on to
  // Tenants (Utility Charges) next to what was bought (its Bulk Utility Bills).
  const supplied = await db.utilityCompany.findMany({ where: { parentCompanyId: companyId, supplierId, isDeleted: false } });
  const utilities = await Promise.all(
    supplied.map(async (p) => {
      const charges = await db.utilityCharge.findMany({ where: { companyId, utilityCompanyId: p.id, isDeleted: false } });
      const bought = a.bulkBills.filter((b) => b.utilityCompanyId === p.id && b.status !== "CANCELLED");
      const sold = roundMoney(charges.reduce((s, c) => s + c.amount, 0));
      const cost = roundMoney(bought.reduce((s, b) => s + b.totalAmount, 0));
      const first = charges.reduce<Date | null>((d, c) => (!d || c.periodStart < d ? c.periodStart : d), null);
      const tenantSide = await utilityTenantSide(db, companyId, p.type as UtilityChargeType, charges);
      return {
        ...tenantSide,
        id: p.id,
        name: p.name,
        type: p.type,
        unitLabel: p.unitLabel ?? null,
        sellingRate: p.ratePerUnit ?? p.fixedAmount ?? null,
        buyingRate: p.buyingRate ?? null,
        charges: charges.length,
        unitsSold: roundMoney(charges.reduce((s, c) => s + (c.unitsUsed ?? 0), 0)),
        sold,
        bills: bought.length,
        bought: cost,
        margin: roundMoney(sold - cost),
        // Its share by the rule (units × buying rate, never more than the charge), on invoiced charges.
        supplierShare: roundMoney(
          charges
            .filter((c) => c.invoiceId && p.buyingRate && (p.type === "ELECTRICITY" || p.type === "WATER"))
            .reduce((s, c) => s + Math.min(c.amount, (c.unitsUsed ?? 0) * (p.buyingRate ?? 0)), 0),
        ),
        firstChargedFrom: first,
      };
    }),
  );

  return {
    supplier,
    /** From the books: its share on unpaid Invoices, all it is owed, and what can be paid out now. */
    // Clamped at zero for display only: the payout reads the figure as it is.
    ledger: await supplierLedgerBalances(db, companyId, supplierId).then((l) => ({ ...l, utilityPayable: roundMoney(Math.max(0, l.utilityPayable)) })),
    utilities,
    totals: supplierTotals({
      bills,
      payments: payments.filter((p) => !p.isCancelled),
      paidAtPurchase: purchases.reduce((t, p) => t + p.amount, 0),
      now,
    }),
    bills,
    payments,
    purchases,
    statement,
  };
}

/**
 * The Tenant side of an in-house utility: every Invoice carrying its Utility
 * Charges (that utility's part, what was paid of it, what is still owed) and
 * every Payment's share of it — the same split the Invoice records.
 */
async function utilityTenantSide(
  db: Db,
  companyId: string,
  type: UtilityChargeType,
  charges: { invoiceId: string | null; unitsUsed: number | null; amount: number; periodStart: Date; periodEnd: Date }[],
) {
  const invoiceIds = [...new Set(charges.map((c) => c.invoiceId).filter((x): x is string => !!x))];
  const invoices = invoiceIds.length
    ? (await db.invoice.findMany({ where: { companyId, id: { in: invoiceIds }, isDeleted: false } })).filter((i) => i.status !== "CANCELLED")
    : [];
  const payments = invoices.length
    ? await db.financialPayment.findMany({
        where: { companyId, invoiceId: { in: invoices.map((i) => i.id) }, isDeleted: false, status: { not: "REFUNDED" } },
      })
    : [];
  const [tenants, units, accounts] = await Promise.all([
    invoices.length ? db.tenant.findMany({ where: { id: { in: [...new Set(invoices.map((i) => i.tenantId))] } } }) : [],
    invoices.length ? db.unit.findMany({ where: { id: { in: [...new Set(invoices.map((i) => i.unitId))] } }, select: { id: true, unitNumber: true } }) : [],
    payments.length ? db.account.findMany({ where: { id: { in: [...new Set(payments.map((p) => p.accountId))] } }, select: { id: true, name: true } }) : [],
  ]);
  const tenantName = (id: string) => {
    const t = tenants.find((x) => x.id === id) as { displayName?: string | null; fullName?: string | null; name?: string | null } | undefined;
    return t?.displayName ?? t?.fullName ?? t?.name ?? "Tenant";
  };

  const invoiceRows: {
    id: string; invoiceNumber: string; invoiceDate: Date; tenant: string; unit: string | null;
    period: { start: Date; end: Date } | null; units: number; charged: number; paid: number; owed: number;
  }[] = [];
  const paymentRows: {
    id: string; receiptNumber: string; paidAt: Date; invoiceNumber: string; tenant: string; amount: number; account: string | null;
  }[] = [];
  for (const inv of invoices) {
    const list = payments.filter((p) => p.invoiceId === inv.id).sort((x, y) => x.paidAt.getTime() - y.paidAt.getTime());
    const split = allocatePaymentsChronologically(invoiceChargeAmounts(inv), list);
    const charged = invoiceChargeAmounts(inv)[type];
    const paid = roundMoney(list.reduce((s, p) => s + (split.get(p.id)?.[type] ?? 0), 0));
    const own = charges.filter((c) => c.invoiceId === inv.id);
    invoiceRows.push({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      tenant: tenantName(inv.tenantId),
      unit: units.find((u) => u.id === inv.unitId)?.unitNumber ?? null,
      period: own.length ? { start: own[0].periodStart, end: own[0].periodEnd } : null,
      units: roundMoney(own.reduce((s, c) => s + (c.unitsUsed ?? 0), 0)),
      charged,
      paid,
      owed: roundMoney(Math.max(0, charged - paid)),
    });
    for (const p of list) {
      const share = split.get(p.id)?.[type] ?? 0;
      if (share <= 0) continue;
      paymentRows.push({
        id: p.id,
        receiptNumber: p.receiptNumber,
        paidAt: p.paidAt,
        invoiceNumber: inv.invoiceNumber,
        tenant: tenantName(inv.tenantId),
        amount: roundMoney(share),
        account: accounts.find((a) => a.id === p.accountId)?.name ?? null,
      });
    }
  }
  invoiceRows.sort((x, y) => y.invoiceDate.getTime() - x.invoiceDate.getTime());
  paymentRows.sort((x, y) => y.paidAt.getTime() - x.paidAt.getTime());
  const unbilled = roundMoney(charges.filter((c) => !c.invoiceId).reduce((s, c) => s + c.amount, 0));
  return {
    invoices: invoiceRows,
    tenantPayments: paymentRows,
    collected: roundMoney(invoiceRows.reduce((s, r) => s + r.paid, 0)),
    outstanding: roundMoney(invoiceRows.reduce((s, r) => s + r.owed, 0)),
    /** Utility Charges not on an Invoice yet. */
    notInvoiced: unbilled,
  };
}

/** Σ balance of open Supplier Bills (for the books health check and Opening Balances). */
export async function unpaidSupplierBillsTotal(db: Db, companyId: string): Promise<number> {
  const rows = await db.supplierBill.findMany({ where: { companyId, status: { not: "CANCELLED" } }, select: { balance: true } });
  return roundMoney(rows.reduce((s, r) => s + (r.balance ?? 0), 0));
}
