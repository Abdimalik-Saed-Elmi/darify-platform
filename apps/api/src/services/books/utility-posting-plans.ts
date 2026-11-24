/**
 * Posting plans for in-house utilities' buying side (pure, no Prisma).
 *
 *   Bulk Utility Bill   Dr Utility Purchases           / Cr Owed to Suppliers
 *   Bill payment        Dr Owed to Suppliers           / Cr Cash & Bank
 *   Supplier Bill       Dr <Expense Category>          / Cr Owed to Suppliers
 *   Supplier payment    Dr Owed to Suppliers           / Cr Cash & Bank
 *
 * Every Owed to Suppliers line carries its Supplier (when known), so the
 * account can be read Supplier by Supplier. Bills also carry their Building.
 * Cancelling any of them is a Reversal of its entry.
 */
import { roundMoney } from "./journal-rules";
import type { JournalLineInput } from "./posting-plans";
import { moneyIn, moneyOut, type CashAndBankEntry } from "@/services/financial/cash-and-bank-rules";

const amt = (n: number | null | undefined) => roundMoney(Math.max(0, n ?? 0));
const building = (id: string | null | undefined) => (id ? { buildingId: id } : {});
const supplier = (id: string | null | undefined) => (id ? { supplierId: id } : {});

/** A Bulk Utility Bill: the cost of the utility, owed to the Supplier until paid. */
export function planBulkUtilityBillJournal(bill: {
  totalAmount: number;
  buildingId?: string | null;
  supplierId?: string | null;
}): JournalLineInput[] | null {
  const total = amt(bill.totalAmount);
  if (total <= 0) return null;
  return [
    { accountKey: "UTILITY_PURCHASES", debit: total, ...building(bill.buildingId) },
    { accountKey: "OWED_TO_UTILITY_PROVIDERS", credit: total, ...building(bill.buildingId), ...supplier(bill.supplierId) },
  ];
}

/** Paying (part of) a Bulk Utility Bill from a Cash & Bank Account. */
export function planBulkUtilityBillPaymentJournal(payment: {
  amount: number;
  accountId: string;
  buildingId?: string | null;
  supplierId?: string | null;
}): JournalLineInput[] | null {
  const amount = amt(payment.amount);
  if (amount <= 0 || !payment.accountId) return null;
  return [
    { accountKey: "OWED_TO_UTILITY_PROVIDERS", debit: amount, ...building(payment.buildingId), ...supplier(payment.supplierId) },
    { cashAndBankAccountId: payment.accountId, credit: amount, ...building(payment.buildingId) },
  ];
}

/** A Supplier Bill: the cost on its Expense Category, owed to the Supplier until paid. */
export function planSupplierBillJournal(bill: {
  totalAmount: number;
  expenseCategoryId: string;
  buildingId?: string | null;
  unitId?: string | null;
  supplierId?: string | null;
}): JournalLineInput[] | null {
  const total = amt(bill.totalAmount);
  if (total <= 0) return null;
  const dims = { ...building(bill.buildingId), ...(bill.unitId ? { unitId: bill.unitId } : {}) };
  return [
    { expenseCategoryId: bill.expenseCategoryId, debit: total, ...dims },
    { accountKey: "OWED_TO_UTILITY_PROVIDERS", credit: total, ...dims, ...supplier(bill.supplierId) },
  ];
}

/** Paying a Supplier from a Cash & Bank Account: against a bill, or a payout of its utility share. */
export function planSupplierPaymentJournal(payment: {
  amount: number;
  accountId: string;
  buildingId?: string | null;
  supplierId?: string | null;
}): JournalLineInput[] | null {
  return planBulkUtilityBillPaymentJournal(payment);
}

/** The money a bill payment takes out of its Cash & Bank Account. */
export function planBulkUtilityBillPaymentEntries(payment: { accountId: string; amount: number }): CashAndBankEntry[] {
  return moneyOut(payment.accountId, payment.amount);
}

/** A cancelled bill payment puts the money back. */
export function planBulkUtilityBillPaymentCancellationEntries(payment: {
  accountId: string;
  amount: number;
}): CashAndBankEntry[] {
  return moneyIn(payment.accountId, payment.amount);
}
