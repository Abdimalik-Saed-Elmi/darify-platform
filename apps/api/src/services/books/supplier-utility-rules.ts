/**
 * A Supplier's share of in-house Utility Charges (pure, no Prisma) — the
 * utility side of what Owner rent is (ADR-0006).
 *
 * When an in-house Utility Provider has a Supplier and a buying rate, each
 * metered Utility Charge on an Invoice is split: units × buying rate belongs
 * to the Supplier (held as Uncollected Supplier Utility until the Tenant pays,
 * then Owed to Suppliers until paid out); the rest is the Company's margin
 * (Utility Income). A flat-fee utility, or one with no Supplier or buying
 * rate, stays all Company income.
 *
 *   Invoice   Dr Tenant Receivable          / Cr Uncollected Supplier Utility (share)
 *                                           / Cr Utility Income (margin)
 *   Payment   Dr Uncollected Supplier Util. / Cr Owed to Suppliers (share of what was paid)
 *   Payout    Dr Owed to Suppliers          / Cr Cash & Bank
 */
import type { ChargeAmounts, UtilityChargeType } from "@/services/financial/charges";
import { roundMoney } from "./journal-rules";

export type SupplierShare = { type: UtilityChargeType; supplierId: string; amount: number };

export type ShareableCharge = {
  type: UtilityChargeType;
  amount: number;
  unitsUsed: number | null;
  /** The Utility Provider's Supplier and buying rate (per unit). */
  supplierId: string | null;
  buyingRate: number | null;
};

const METERED: UtilityChargeType[] = ["ELECTRICITY", "WATER"];

/** Each Supplier's share of an Invoice's Utility Charges, per utility (never more than the charge). */
export function invoiceSupplierShares(charges: ShareableCharge[]): SupplierShare[] {
  const out = new Map<string, SupplierShare>();
  for (const c of charges) {
    if (!c.supplierId || !(c.buyingRate && c.buyingRate > 0) || !METERED.includes(c.type)) continue;
    const share = roundMoney(Math.min(Math.max(0, c.amount), Math.max(0, (c.unitsUsed ?? 0) * c.buyingRate)));
    if (share <= 0) continue;
    const key = `${c.type}:${c.supplierId}`;
    const row = out.get(key) ?? { type: c.type, supplierId: c.supplierId, amount: 0 };
    row.amount = roundMoney(row.amount + share);
    out.set(key, row);
  }
  return [...out.values()];
}

/** The shares an Invoice can carry: no more, per utility, than what it bills for that utility. */
export function capShares(shares: SupplierShare[], charges: ChargeAmounts): SupplierShare[] {
  return shares
    .map((s) => ({ ...s, amount: roundMoney(Math.min(s.amount, Math.max(0, charges[s.type] ?? 0))) }))
    .filter((s) => s.amount > 0);
}

/**
 * What a Payment moves from Uncollected Supplier Utility to Owed to Suppliers:
 * for each share, the Supplier's part of what this Payment paid of that
 * utility — counted cumulatively (with what earlier Payments paid), so the
 * whole share has moved exactly when the utility is fully paid.
 */
export function paymentSupplierCollections(input: {
  shares: SupplierShare[];
  charges: ChargeAmounts;
  paidBefore: ChargeAmounts;
  paidNow: ChargeAmounts;
}): { supplierId: string; amount: number }[] {
  const out = new Map<string, number>();
  for (const s of input.shares) {
    const charge = input.charges[s.type] ?? 0;
    if (charge <= 0) continue;
    const ratio = Math.min(1, s.amount / charge);
    const before = Math.min(charge, input.paidBefore[s.type] ?? 0);
    const after = Math.min(charge, before + (input.paidNow[s.type] ?? 0));
    const moved = roundMoney(roundMoney(after * ratio) - roundMoney(before * ratio));
    if (moved > 0) out.set(s.supplierId, roundMoney((out.get(s.supplierId) ?? 0) + moved));
  }
  return [...out].map(([supplierId, amount]) => ({ supplierId, amount }));
}
