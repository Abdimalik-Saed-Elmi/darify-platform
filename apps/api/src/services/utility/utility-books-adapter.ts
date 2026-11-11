import type { Prisma } from "@prisma/client";
import {
  CATCH_UP_SEQUENCE,
  registerCatchUpProvider,
  type CatchUpCandidate,
} from "@/services/books/ports/catch-up-port";
import { registerSourceDescriber, sourceKey, type SourceDescription, type SourceRef } from "@/services/books/ports/source-port";
import { registerUtilitySubledger, type UtilitySubledger } from "@/services/books/ports/subledger-port";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planBulkUtilityBillJournal, planBulkUtilityBillPaymentJournal } from "@/services/books/utility-posting-plans";

/**
 * What the utility area tells the books (P2-1 slice 3): its in-house Utility
 * Providers (which Supplier stands behind each), unpaid Bulk Utility Bills,
 * and which bills and payments are waiting for a Journal Entry. Every read
 * here was a read the books made themselves before the inversion, moved line
 * for line. The Suppliers' utility-share arithmetic stays in the books
 * (`supplier-utility*`): it reads pm's Utility Charges and Invoices, and the
 * pm → utility direction is decided with the utility placement (ADR-011 note).
 */

type Db = Prisma.TransactionClient;

const provider = (p: { id: string; supplierId: string | null; buyingRate: number | null }) => ({
  id: p.id,
  supplierId: p.supplierId,
  buyingRate: p.buyingRate,
});

export const utilitySubledger: UtilitySubledger = {
  async providers(db, companyId) {
    return (await db.utilityCompany.findMany({ where: { parentCompanyId: companyId } })).map(provider);
  },
  async providersById(db, providerIds) {
    if (!providerIds.length) return [];
    return (await db.utilityCompany.findMany({ where: { id: { in: providerIds } } })).map(provider);
  },
  async unpaidBulkBillBalances(db, companyId) {
    const rows = await db.bulkUtilityBill.findMany({ where: { companyId, status: { not: "CANCELLED" } }, select: { balance: true } });
    return rows.map((r) => r.balance ?? 0);
  },
  async bulkBillsBefore(db, companyId, start) {
    const bills = await db.bulkUtilityBill.findMany({
      where: { companyId, status: { not: "CANCELLED" }, billDate: { lt: start } },
    });
    const payments = await db.bulkUtilityBillPayment.findMany({
      where: { companyId, isCancelled: false, paidAt: { lt: start } },
    });
    return {
      bills: bills.map((b) => ({
        id: b.id,
        utilityType: b.utilityType,
        periodKey: b.periodKey,
        reference: b.reference ?? null,
        billDate: b.billDate,
        totalAmount: b.totalAmount,
      })),
      payments: payments.map((p) => ({ bulkUtilityBillId: p.bulkUtilityBillId, amount: p.amount, paidAt: p.paidAt })),
    };
  },
};

/** Bulk Utility Bills and their payments waiting for their entry (a payment on a cancelled bill is skipped). */
async function listWaitingBulkBills(db: Db, companyId: string): Promise<CatchUpCandidate[]> {
  const out: CatchUpCandidate[] = [];
  const bills = (await db.bulkUtilityBill.findMany({ where: { companyId } })).filter((b) => b.status !== "CANCELLED");
  const billById = new Map(bills.map((b) => [b.id, b]));
  for (const b of bills) {
    out.push({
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
    out.push({
      kind: "BULK_UTILITY_BILL_PAYMENT",
      source: { type: JOURNAL_SOURCE.BULK_UTILITY_BILL_PAYMENT, id: p.id },
      date: p.paidAt,
      memo: `Bulk Utility Bill payment${p.reference ? ` ${p.reference}` : ""}`,
      createdById: p.recordedById,
      lines: async () => planBulkUtilityBillPaymentJournal({ amount: p.amount, accountId: p.accountId, buildingId: bill.buildingId, supplierId: bill.supplierId }),
    });
  }
  return out;
}

/** A Bulk Utility Bill payment's bill, for the accounting screens' "View" link (P2-1 slice 7a). */
async function describeUtilitySources(db: Db, refs: SourceRef[]): Promise<Map<string, SourceDescription>> {
  const bulkBillPaymentIds = refs.map((r) => r.id);
  const bulkBillPayments = bulkBillPaymentIds.length
    ? await db.bulkUtilityBillPayment.findMany({ where: { id: { in: bulkBillPaymentIds } }, select: { id: true, bulkUtilityBillId: true } })
    : [];
  const billOf = new Map(bulkBillPayments.map((p) => [p.id, p.bulkUtilityBillId] as [string, string]));
  const out = new Map<string, SourceDescription>();
  for (const ref of refs) {
    const billId = billOf.get(ref.id);
    if (billId) out.set(sourceKey(ref), { parentId: billId });
  }
  return out;
}

/** Plug the utility area into the books' ports. Idempotent. */
export function registerUtilityBooksPorts(): void {
  registerUtilitySubledger(utilitySubledger);
  registerSourceDescriber({ area: "utility", types: [JOURNAL_SOURCE.BULK_UTILITY_BILL_PAYMENT], describe: describeUtilitySources });
  registerCatchUpProvider({
    area: "utility",
    kinds: ["BULK_UTILITY_BILL", "BULK_UTILITY_BILL_PAYMENT"],
    sequence: CATCH_UP_SEQUENCE.UTILITY_BILLS,
    listWaiting: (db, companyId) => listWaitingBulkBills(db, companyId),
  });
}
