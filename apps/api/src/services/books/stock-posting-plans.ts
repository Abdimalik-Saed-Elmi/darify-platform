/**
 * Posting plans for Supplies, Shop Products and the Shop (pure, no Prisma).
 *
 *   Stock In                Dr Stock (by kind)                     / Cr Cash & Bank
 *   Opening Stock (on/after the Books Start Date)
 *                           Dr Stock (by kind)                     / Cr Opening Balances
 *   Supply usage            Dr Supplies Used | Repairs & Maintenance (Maintenance Request)
 *                              | Owner Funds Payable (charged to the Owner)  / Cr Stock – Supplies
 *   Shop sale               Dr Cash & Bank (paid) + Dr Shop Receivable (owed) / Cr Shop Sales (net of discount)
 *                           Dr Cost of Shop Sales                  / Cr Stock – Shop (Σ batch cost)
 *   Shop Account payment    Dr Cash & Bank                         / Cr Shop Receivable
 *   Stock Adjustment        Dr Stock Losses                        / Cr Stock (by kind)
 *
 * A void is a Reversal of the sale's entry. Cost always comes from the Stock
 * Batches drawn (ADR-0003); a cost-missing batch counts 0 until its cost is
 * set, and then the events that drew from it are re-posted (see
 * stock-postings.service.ts).
 */
import { JournalRuleError, roundMoney } from "./journal-rules";
import type { SystemAccountKey } from "./chart-of-accounts";
import type { JournalLineInput } from "./posting-plans";

export type StockKind = "SUPPLY" | "SHOP_PRODUCT";

const amt = (n: number | null | undefined) => roundMoney(Math.max(0, n ?? 0));
const dims = (d: { buildingId?: string | null; unitId?: string | null }) => ({
  ...(d.buildingId ? { buildingId: d.buildingId } : {}),
  ...(d.unitId ? { unitId: d.unitId } : {}),
});

/** The stock asset an item kind is held in. */
export function stockAccountKey(kind: StockKind): SystemAccountKey {
  return kind === "SUPPLY" ? "STOCK_SUPPLIES" : "STOCK_SHOP";
}

/** Stock In, paid now: the stock asset against the Cash & Bank Account, for what was paid. */
export function planStockInJournal(batch: {
  kind: StockKind;
  totalCost: number | null | undefined;
  paidFromAccountId: string | null | undefined;
}): JournalLineInput[] | null {
  const total = amt(batch.totalCost);
  if (total <= 0) return null;
  if (!batch.paidFromAccountId) throw new JournalRuleError("A paid Stock In needs its Cash & Bank Account");
  return [
    { accountKey: stockAccountKey(batch.kind), debit: total },
    { cashAndBankAccountId: batch.paidFromAccountId, credit: total },
  ];
}

/**
 * An item's Opening Stock batch dated on or after the Books Start Date (a new
 * item that arrived with stock): stock the Company already had, so it is
 * equity (Opening Balances), not a purchase. Nothing while its cost is missing.
 */
export function planOpeningStockJournal(batch: {
  kind: StockKind;
  quantityReceived: number;
  costPerUnit: number;
  costMissing: boolean | null | undefined;
}): JournalLineInput[] | null {
  if (batch.costMissing) return null;
  const value = amt(batch.quantityReceived * batch.costPerUnit);
  if (value <= 0) return null;
  return [
    { accountKey: stockAccountKey(batch.kind), debit: value },
    { accountKey: "OPENING_BALANCES", credit: value },
  ];
}

/**
 * Using a Supply: its batch cost leaves Stock – Supplies. Charged to the Owner,
 * it lowers what the Company owes that Owner (the Owner Charge on the Owner
 * Ledger); for a Maintenance Request it is Repairs & Maintenance; otherwise
 * Supplies Used.
 */
export function planSupplyUsageJournal(usage: {
  totalCost: number | null | undefined;
  maintenanceRequestId?: string | null;
  chargedToOwner?: boolean | null;
  ownerId?: string | null;
  unitId?: string | null;
  buildingId?: string | null;
}): JournalLineInput[] | null {
  const cost = amt(usage.totalCost);
  if (cost <= 0) return null;
  const where = dims(usage);
  let debit: JournalLineInput;
  if (usage.chargedToOwner) {
    if (!usage.ownerId) throw new JournalRuleError("A usage charged to the Owner needs its Owner");
    debit = { accountKey: "OWNER_FUNDS_PAYABLE", debit: cost, ownerId: usage.ownerId, ...where };
  } else {
    debit = {
      accountKey: usage.maintenanceRequestId ? "REPAIRS_MAINTENANCE" : "SUPPLIES_USED",
      debit: cost,
      ...where,
    };
  }
  return [debit, { accountKey: "STOCK_SUPPLIES", credit: cost, ...where }];
}

/**
 * A Shop sale: Shop Sales income for the total net of discount, received into
 * the Cash & Bank Account (paid part) and/or owed on the Tenant's Shop Account
 * (Shop Receivable); and its batch cost from Stock – Shop to Cost of Shop Sales.
 */
export function planShopSaleJournal(sale: {
  grandTotal: number;
  amountPaid: number;
  amountOwed: number;
  paidIntoAccountId?: string | null;
  costOfSales: number;
  unitId?: string | null;
}): JournalLineInput[] | null {
  const total = amt(sale.grandTotal);
  const paid = amt(sale.amountPaid);
  const owed = amt(sale.amountOwed);
  const cost = amt(sale.costOfSales);
  if (Math.round((paid + owed) * 100) !== Math.round(total * 100)) {
    throw new JournalRuleError("A Shop sale's paid and owed amounts must add up to its total");
  }
  if (paid > 0 && !sale.paidIntoAccountId) {
    throw new JournalRuleError("A paid Shop sale needs the Cash & Bank Account it was paid into");
  }
  const where = dims({ unitId: sale.unitId });
  const lines: JournalLineInput[] = [];
  if (total > 0) {
    if (paid > 0) lines.push({ cashAndBankAccountId: sale.paidIntoAccountId!, debit: paid, ...where });
    if (owed > 0) lines.push({ accountKey: "SHOP_RECEIVABLE", debit: owed, ...where });
    lines.push({ accountKey: "SHOP_SALES", credit: total, ...where });
  }
  if (cost > 0) {
    lines.push({ accountKey: "COST_OF_SHOP_SALES", debit: cost, ...where });
    lines.push({ accountKey: "STOCK_SHOP", credit: cost, ...where });
  }
  return lines.length ? lines : null;
}

/** A Shop Account payment clears Shop Receivable into the Cash & Bank Account. */
export function planShopAccountPaymentJournal(payment: {
  amount: number;
  paidIntoAccountId: string | null | undefined;
  unitId?: string | null;
}): JournalLineInput[] | null {
  const amount = amt(payment.amount);
  if (amount <= 0) return null;
  if (!payment.paidIntoAccountId) throw new JournalRuleError("A Shop Account payment needs its Cash & Bank Account");
  const where = dims({ unitId: payment.unitId });
  return [
    { cashAndBankAccountId: payment.paidIntoAccountId, debit: amount, ...where },
    { accountKey: "SHOP_RECEIVABLE", credit: amount, ...where },
  ];
}

/** A Stock Adjustment (stock lost, or a cost write-down): the value lost is a Stock Loss. */
export function planStockAdjustmentJournal(adjustment: {
  kind: StockKind;
  valueLost: number | null | undefined;
}): JournalLineInput[] | null {
  const value = amt(adjustment.valueLost);
  if (value <= 0) return null;
  return [
    { accountKey: "STOCK_LOSSES", debit: value },
    { accountKey: stockAccountKey(adjustment.kind), credit: value },
  ];
}
