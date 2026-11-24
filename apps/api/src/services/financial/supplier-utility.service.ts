import type { Invoice, Prisma } from "@prisma/client";
import {
  allocatePaymentsChronologically,
  emptyCharges,
  invoiceChargeAmounts,
  sumCharges,
  type ChargeAmounts,
  type UtilityChargeType,
} from "@/services/financial/charges";
import { utilitySubledger } from "@/services/books/ports/subledger-port";
import {
  capShares,
  invoiceSupplierShares,
  paymentSupplierCollections,
  type SupplierShare,
} from "@/services/books/supplier-utility-rules";

/**
 * Suppliers' shares of an Invoice's Utility Charges, read from the database
 * (supplier-utility-rules has the rules). Used when an Invoice or Payment is
 * posted, by the catch-up, and by the one-time re-post.
 */

type Db = Prisma.TransactionClient;

/** Each Supplier's share of this Invoice's Utility Charges (empty when none). */
export async function invoiceSupplierSharesFor(db: Db, companyId: string, invoice: Invoice): Promise<SupplierShare[]> {
  const charges = await db.utilityCharge.findMany({ where: { companyId, invoiceId: invoice.id, isDeleted: false } });
  const providerIds = [...new Set(charges.map((c) => c.utilityCompanyId).filter((x): x is string => !!x))];
  if (!providerIds.length) return [];
  const providers = await utilitySubledger().providersById(db, providerIds);
  const byId = new Map(providers.map((p) => [p.id, p]));
  const shares = invoiceSupplierShares(
    charges.map((c) => {
      const p = c.utilityCompanyId ? byId.get(c.utilityCompanyId) : undefined;
      return {
        type: c.type as UtilityChargeType,
        amount: c.amount,
        unitsUsed: c.unitsUsed ?? null,
        supplierId: p?.supplierId ?? null,
        buyingRate: p?.buyingRate ?? null,
      };
    }),
  );
  return capShares(shares, invoiceChargeAmounts(invoice));
}

/**
 * What one Payment on `invoice` moves to Owed to Suppliers: its utility split
 * (`paidNow`) after what the earlier active Payments paid (oldest first).
 */
export async function paymentSupplierCollectionsFor(
  db: Db,
  companyId: string,
  input: { invoice: Invoice; paymentId: string; paidAt: Date; paidNow: ChargeAmounts; shares?: SupplierShare[] },
): Promise<{ supplierId: string; amount: number }[]> {
  const shares = input.shares ?? (await invoiceSupplierSharesFor(db, companyId, input.invoice));
  if (!shares.length) return [];
  const charges = invoiceChargeAmounts(input.invoice);
  const others = (
    await db.financialPayment.findMany({
      where: { companyId, invoiceId: input.invoice.id, isDeleted: false, status: { not: "REFUNDED" } },
    })
  ).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
  const splits = allocatePaymentsChronologically(charges, others);
  let paidBefore = emptyCharges();
  for (const p of others) {
    if (p.id === input.paymentId) break;
    if (p.paidAt.getTime() > input.paidAt.getTime()) break;
    paidBefore = sumCharges(paidBefore, splits.get(p.id) ?? emptyCharges());
  }
  return paymentSupplierCollections({ shares, charges, paidBefore, paidNow: input.paidNow });
}
