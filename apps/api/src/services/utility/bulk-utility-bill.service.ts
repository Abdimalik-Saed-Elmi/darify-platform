import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import { companyCurrency } from "@/services/company-currency";
import { formatMoney } from "@/utils/money";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE } from "@/services/financial/cash-and-bank-rules";
import { assertBooksOpenFor, postJournalEntry, reverseJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { roundMoney } from "@/services/books/journal-rules";
import {
  planBulkUtilityBillJournal,
  planBulkUtilityBillPaymentCancellationEntries,
  planBulkUtilityBillPaymentEntries,
  planBulkUtilityBillPaymentJournal,
} from "@/services/books/utility-posting-plans";
import { businessCalendarMonthKey, businessMonthDateRange } from "@/utils/business-timezone";
import {
  assertBulkBillCancellable,
  BulkUtilityBillError,
  bulkBillTotals,
  cancelledPeriodKey,
  dayKey,
  isBulkBillOverdue,
  periodsOverlap,
  planBulkBillPayment,
  planBulkUtilityBill,
  sellingRateOf,
  utilityMargin,
  type BulkBillInput,
  type BulkBillStatus,
} from "./bulk-utility-bill-rules";

/**
 * Bulk Utility Bills: what an in-house Utility Provider's Supplier bills the
 * Company for one Building and period, owed (Owed to Suppliers) until
 * paid from a Cash & Bank Account, possibly in parts.
 *
 * The `…Tx` writers run inside the caller's `withCashAndBankTransaction`: the
 * record, its cash and its Journal Entry commit together or not at all.
 */

type Db = Prisma.TransactionClient;

const ACTIVE_STATUSES: BulkBillStatus[] = ["UNPAID", "PART_PAID", "PAID"];

const periodLabel = (start: Date, end: Date) => `${dayKey(start)} to ${dayKey(end)}`;

// ------------------------------------------------------------------ writers

export async function createBulkUtilityBillTx(
  tx: Db,
  input: {
    companyId: string;
    utilityCompanyId: string;
    buildingId: string;
    bill: BulkBillInput;
    createdById?: string | null;
    now?: Date;
  },
) {
  const { companyId } = input;
  const provider = await tx.utilityCompany.findFirst({
    where: { id: input.utilityCompanyId, parentCompanyId: companyId, isDeleted: false },
  });
  if (!provider) throw new BulkUtilityBillError("Service Provider not found", 404);
  const building = await tx.building.findFirst({
    where: { id: input.buildingId, companyId, isDeleted: false },
  });
  if (!building) throw new BulkUtilityBillError("Building not found", 404);
  const assigned = provider.assignedBuildingIds ?? [];
  if (assigned.length > 0 && !assigned.includes(building.id)) {
    throw new BulkUtilityBillError(`${provider.name} does not serve ${building.name}`);
  }

  const plan = planBulkUtilityBill(
    {
      id: provider.id,
      type: provider.type,
      isOwnCompanyUtility: provider.isOwnCompanyUtility,
      buyingRate: provider.buyingRate ?? null,
      unitLabel: provider.unitLabel ?? null,
      supplierId: provider.supplierId ?? null,
    },
    input.bill,
    input.now,
  );
  if (plan.supplierId) {
    const supplier = await tx.supplier.findFirst({ where: { id: plan.supplierId, companyId } });
    if (!supplier) throw new BulkUtilityBillError("Supplier not found");
  }

  const others = await tx.bulkUtilityBill.findMany({
    where: {
      companyId,
      utilityCompanyId: provider.id,
      buildingId: building.id,
      status: { in: ACTIVE_STATUSES },
    },
  });
  const clash = others.find((o) => periodsOverlap(o, plan));
  if (clash) {
    throw new BulkUtilityBillError(
      `${building.name} already has a ${provider.name} bill for ${periodLabel(clash.periodStart, clash.periodEnd)}`,
    );
  }

  const bill = await tx.bulkUtilityBill.create({
    data: {
      companyId,
      utilityCompanyId: provider.id,
      buildingId: building.id,
      utilityType: provider.type,
      periodKey: plan.periodKey,
      periodStart: plan.periodStart,
      periodEnd: plan.periodEnd,
      billDate: plan.billDate,
      dueDate: plan.dueDate,
      usage: plan.usage,
      unitLabel: plan.unitLabel,
      buyingRate: plan.buyingRate,
      suggestedTotal: plan.suggestedTotal,
      totalAmount: plan.totalAmount,
      paidAmount: 0,
      balance: plan.balance,
      status: "UNPAID",
      supplierId: plan.supplierId,
      reference: plan.reference,
      notes: plan.notes,
      createdById: input.createdById ?? null,
    },
  });

  const lines = planBulkUtilityBillJournal({ totalAmount: plan.totalAmount, buildingId: building.id, supplierId: plan.supplierId });
  if (lines) {
    await postJournalEntry(tx, {
      companyId,
      date: plan.billDate,
      source: { type: JOURNAL_SOURCE.BULK_UTILITY_BILL, id: bill.id },
      memo: `Bulk Utility Bill: ${provider.name}, ${building.name} (${periodLabel(plan.periodStart, plan.periodEnd)})`,
      lines,
      createdById: input.createdById,
    });
  }
  return bill;
}

/** Re-derive paid / balance / status from the bill's active payments. */
async function recomputeBulkBill(tx: Db, billId: string) {
  const bill = await tx.bulkUtilityBill.findUniqueOrThrow({ where: { id: billId } });
  const payments = await tx.bulkUtilityBillPayment.findMany({
    where: { bulkUtilityBillId: billId, isCancelled: false },
  });
  const totals = bulkBillTotals(
    { totalAmount: bill.totalAmount, cancelled: bill.status === "CANCELLED" },
    payments,
  );
  return tx.bulkUtilityBill.update({ where: { id: billId }, data: totals });
}

export async function recordBulkUtilityBillPaymentTx(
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
  const bill = await tx.bulkUtilityBill.findFirst({ where: { id: input.billId, companyId } });
  if (!bill) throw new BulkUtilityBillError("Bulk Utility Bill not found", 404);
  const paidAt = input.paidAt ?? input.now ?? new Date();
  if (Number.isNaN(paidAt.getTime())) throw new BulkUtilityBillError("Payment date is invalid");
  await assertBooksOpenFor(tx, companyId, paidAt, "The payment date");

  const currency = await companyCurrency(companyId, tx);
  const plan = planBulkBillPayment(bill, input, (n) => formatMoney(n, currency));
  if (input.paymentMethodId) {
    const method = await tx.paymentMethod.findFirst({
      where: { id: input.paymentMethodId, companyId, isDeleted: false },
    });
    if (!method) throw new BulkUtilityBillError("Payment method not found");
  }

  const [provider, building] = await Promise.all([
    tx.utilityCompany.findFirst({ where: { id: bill.utilityCompanyId } }),
    tx.building.findFirst({ where: { id: bill.buildingId } }),
  ]);
  const label = `${provider?.name ?? "Utility"}, ${building?.name ?? "Building"} (${periodLabel(bill.periodStart, bill.periodEnd)})`;

  const payment = await tx.bulkUtilityBillPayment.create({
    data: {
      companyId,
      bulkUtilityBillId: bill.id,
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
    entries: planBulkUtilityBillPaymentEntries({ accountId: input.accountId!, amount: plan.amount }),
    description: `Bulk Utility Bill payment: ${label}`,
    referenceType: CASH_AND_BANK_REFERENCE.BULK_UTILITY_BILL_PAYMENT,
    referenceId: payment.id,
    requireFunds: true,
    requireActive: true,
  });
  await tx.bulkUtilityBillPayment.update({
    where: { id: payment.id },
    data: { cashAndBankTransactionId: posted[0]?.transactionId ?? null },
  });
  const lines = planBulkUtilityBillPaymentJournal({
    amount: plan.amount,
    accountId: input.accountId!,
    buildingId: bill.buildingId,
    supplierId: bill.supplierId,
  });
  if (lines) {
    await postJournalEntry(tx, {
      companyId,
      date: paidAt,
      source: { type: JOURNAL_SOURCE.BULK_UTILITY_BILL_PAYMENT, id: payment.id },
      memo: `Bulk Utility Bill payment: ${label}`,
      lines,
      createdById: input.recordedById,
    });
  }
  await recomputeBulkBill(tx, bill.id);
  return payment;
}

export async function cancelBulkUtilityBillPaymentTx(
  tx: Db,
  input: { companyId: string; paymentId: string; reason: string; userId?: string | null; now?: Date },
) {
  const reason = (input.reason ?? "").trim();
  if (!reason) throw new BulkUtilityBillError("A reason is required to cancel");
  const payment = await tx.bulkUtilityBillPayment.findFirst({
    where: { id: input.paymentId, companyId: input.companyId },
  });
  if (!payment) throw new BulkUtilityBillError("Payment not found", 404);
  if (payment.isCancelled) throw new BulkUtilityBillError("This payment is already cancelled", 409);
  await assertBooksOpenFor(tx, input.companyId, payment.paidAt, "This payment");

  const updated = await tx.bulkUtilityBillPayment.updateMany({
    where: { id: payment.id, isCancelled: false },
    data: {
      isCancelled: true,
      cancelledAt: input.now ?? new Date(),
      cancelReason: reason,
      cancelledById: input.userId ?? null,
    },
  });
  if (updated.count === 0) throw new BulkUtilityBillError("This payment is already cancelled", 409);

  // Putting the money back may hit an account deactivated since (not deleted).
  await postCashAndBank(tx, {
    companyId: input.companyId,
    entries: planBulkUtilityBillPaymentCancellationEntries({ accountId: payment.accountId, amount: payment.amount }),
    description: `Bulk Utility Bill payment cancelled: ${reason}`,
    referenceType: CASH_AND_BANK_REFERENCE.BULK_UTILITY_BILL_PAYMENT_CANCEL,
    referenceId: payment.id,
  });
  await reverseJournalEntry(tx, {
    companyId: input.companyId,
    source: { type: JOURNAL_SOURCE.BULK_UTILITY_BILL_PAYMENT, id: payment.id },
    reason,
    createdById: input.userId,
    now: input.now,
  });
  await recomputeBulkBill(tx, payment.bulkUtilityBillId);
  return { ...payment, isCancelled: true, cancelReason: reason };
}

export async function cancelBulkUtilityBillTx(
  tx: Db,
  input: { companyId: string; billId: string; reason: string; userId?: string | null; now?: Date },
) {
  const reason = (input.reason ?? "").trim();
  if (!reason) throw new BulkUtilityBillError("A reason is required to cancel");
  const bill = await tx.bulkUtilityBill.findFirst({ where: { id: input.billId, companyId: input.companyId } });
  if (!bill) throw new BulkUtilityBillError("Bulk Utility Bill not found", 404);
  const activePayments = await tx.bulkUtilityBillPayment.count({
    where: { bulkUtilityBillId: bill.id, isCancelled: false },
  });
  assertBulkBillCancellable(bill, activePayments);

  const cancelled = await tx.bulkUtilityBill.update({
    where: { id: bill.id },
    data: {
      status: "CANCELLED",
      balance: 0,
      periodKey: cancelledPeriodKey(bill.periodKey, bill.id),
      cancelReason: reason,
      cancelledAt: input.now ?? new Date(),
      cancelledById: input.userId ?? null,
    },
  });
  await reverseJournalEntry(tx, {
    companyId: input.companyId,
    source: { type: JOURNAL_SOURCE.BULK_UTILITY_BILL, id: bill.id },
    reason,
    createdById: input.userId,
    now: input.now,
  });
  return cancelled;
}

// ------------------------------------------------------------------ public (own transaction)

export const createBulkUtilityBill = (input: Parameters<typeof createBulkUtilityBillTx>[1]) =>
  withCashAndBankTransaction((tx) => createBulkUtilityBillTx(tx, input));

export const recordBulkUtilityBillPayment = (input: Parameters<typeof recordBulkUtilityBillPaymentTx>[1]) =>
  withCashAndBankTransaction((tx) => recordBulkUtilityBillPaymentTx(tx, input));

export const cancelBulkUtilityBillPayment = (input: Parameters<typeof cancelBulkUtilityBillPaymentTx>[1]) =>
  withCashAndBankTransaction((tx) => cancelBulkUtilityBillPaymentTx(tx, input));

export const cancelBulkUtilityBill = (input: Parameters<typeof cancelBulkUtilityBillTx>[1]) =>
  withCashAndBankTransaction((tx) => cancelBulkUtilityBillTx(tx, input));

// ------------------------------------------------------------------ reads

/** In-house Utility Providers (with buying side) and the Buildings they serve: the New bill form and the sidebar. */
export async function getBulkUtilityBillContext(companyId: string) {
  const providers = await prisma.utilityCompany.findMany({
    where: { parentCompanyId: companyId, isDeleted: false, isOwnCompanyUtility: true },
    select: {
      id: true,
      name: true,
      type: true,
      isActive: true,
      unitLabel: true,
      ratePerUnit: true,
      fixedAmount: true,
      buyingRate: true,
      supplierId: true,
      supplier: { select: { id: true, name: true } },
      assignedBuildingIds: true,
    },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });
  const buildings = providers.length
    ? await prisma.building.findMany({
        where: { companyId, isDeleted: false },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  return {
    enabled: providers.length > 0,
    providers: providers.map((p) => {
      const sellingRate = sellingRateOf(p);
      return { ...p, sellingRate, margin: utilityMargin({ sellingRate, buyingRate: p.buyingRate }) };
    }),
    buildings,
  };
}

export type BulkBillListFilters = {
  buildingId?: string;
  utilityCompanyId?: string;
  status?: string;
  /** Inclusive "YYYY-MM" months the period starts in. */
  fromMonth?: string;
  toMonth?: string;
  search?: string;
};

const monthBounds = (key: string | undefined, edge: "from" | "to", timeZone: string) => {
  const m = key ? /^(\d{4})-(\d{2})$/.exec(key) : null;
  if (!m) return undefined;
  const range = businessMonthDateRange(Number(m[1]), Number(m[2]), timeZone);
  // Bill periods are stored as UTC day starts; widen by a day so time zones never drop one.
  return edge === "from" ? new Date(range.from.getTime() - 86_400_000) : range.to;
};

export async function listBulkUtilityBills(companyId: string, filters: BulkBillListFilters = {}, now = new Date()) {
  const status = filters.status?.toUpperCase();
  const tz = await companyTimeZone(prisma, companyId);
  const from = monthBounds(filters.fromMonth, "from", tz);
  const to = monthBounds(filters.toMonth, "to", tz);
  const where: Prisma.BulkUtilityBillWhereInput = {
    companyId,
    ...(filters.buildingId ? { buildingId: filters.buildingId } : {}),
    ...(filters.utilityCompanyId ? { utilityCompanyId: filters.utilityCompanyId } : {}),
    ...(status && ["UNPAID", "PART_PAID", "PAID", "CANCELLED"].includes(status)
      ? { status: status as BulkBillStatus }
      : status === "OPEN" || status === "OVERDUE"
        ? { status: { in: ["UNPAID", "PART_PAID"] } }
        : status === "ALL"
          ? {}
          : { status: { in: ACTIVE_STATUSES } }),
    ...(from || to ? { periodStart: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(filters.search?.trim()
      ? {
          OR: [
            { reference: { contains: filters.search.trim(), mode: "insensitive" } },
            { notes: { contains: filters.search.trim(), mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [bills, open, monthPayments] = await Promise.all([
    prisma.bulkUtilityBill.findMany({
      where,
      orderBy: [{ periodStart: "desc" }, { createdAt: "desc" }],
      take: 1000,
      include: {
        utilityCompany: { select: { id: true, name: true, type: true } },
        building: { select: { id: true, name: true } },
        supplier: { select: { id: true, name: true } },
      },
    }),
    prisma.bulkUtilityBill.findMany({
      where: { companyId, status: { in: ["UNPAID", "PART_PAID"] } },
      select: { status: true, balance: true, dueDate: true },
    }),
    (() => {
      const key = businessCalendarMonthKey(now, tz);
      const [y, m] = key.split("-").map(Number);
      const range = businessMonthDateRange(y, m, tz);
      return prisma.bulkUtilityBillPayment.aggregate({
        where: { companyId, isCancelled: false, paidAt: { gte: range.from, lte: range.to } },
        _sum: { amount: true },
        _count: { _all: true },
      });
    })(),
  ]);

  const rows = bills
    .map((b) => ({ ...b, overdue: isBulkBillOverdue(b, now) }))
    .filter((b) => (status === "OVERDUE" ? b.overdue : true));
  const overdue = open.filter((b) => isBulkBillOverdue(b, now));
  return {
    rows,
    summary: {
      owed: roundMoney(open.reduce((s, b) => s + b.balance, 0)),
      openCount: open.length,
      overdue: roundMoney(overdue.reduce((s, b) => s + b.balance, 0)),
      overdueCount: overdue.length,
      paidThisMonth: roundMoney(monthPayments._sum.amount ?? 0),
      paymentsThisMonth: monthPayments._count._all,
    },
  };
}

export async function getBulkUtilityBill(companyId: string, billId: string, now = new Date()) {
  const bill = await prisma.bulkUtilityBill.findFirst({
    where: { id: billId, companyId },
    include: {
      utilityCompany: { select: { id: true, name: true, type: true, unitLabel: true } },
      building: { select: { id: true, name: true } },
      supplier: { select: { id: true, name: true } },
      payments: {
        orderBy: { paidAt: "desc" },
        include: {
          account: { select: { id: true, name: true } },
          paymentMethod: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!bill) throw new BulkUtilityBillError("Bulk Utility Bill not found", 404);
  return { ...bill, overdue: isBulkBillOverdue(bill, now) };
}
