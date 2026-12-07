import { PosSaleStatus, type PosSale, type PosTenantPayment, type Prisma } from "@prisma/client";
import { postCashAndBank } from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE } from "@/services/financial/cash-and-bank-rules";
import {
  newStockRecordId,
  returnDrawnStock,
  STOCK_DRAW_SOURCE,
} from "@/services/stock/stock.service";
import {
  buildShopAccountRows,
  planShopAccountPayment,
  planShopSaleVoid,
  shopAccountBalance,
  type ShopAccountPaymentPlan,
  type ShopAccountRow,
  type ShopSaleVoidPlan,
} from "./shop-account-rules";
import { ShopSaleRuleError } from "./shop-sale-rules";
import { assertBooksOpenFor } from "@/services/books/books.service";
import { postShopAccountPaymentBooks, reverseShopSaleBooks } from "./shop-postings.service";
import { nullOrUnsetArms } from "@/utils/mongo-filters";

/**
 * Shop Accounts: what Tenants owe on Shop sales, the payments that clear it,
 * and voiding a sale (a Reversal).
 *
 *   withStockTransaction((tx) => recordShopAccountPayment(tx, { ... }));
 *   withStockTransaction((tx) => voidShopSale(tx, { ... }));
 *
 * Payments and voids both lower a Tenant's balance, so each first writes the
 * Tenant document (`lockShopAccount`): two at once for one Tenant conflict and
 * one is re-run against the new balance, so payments never exceed what is owed
 * and a void never leaves the Shop Account in credit.
 */

/**
 * Sales that count: not voided (sales from before voiding have no status).
 * Status never written, null, or COMPLETED. On PostgreSQL there is no `isSet`; PosSale.status is
 * measured (M2 ticket 59: absent became NULL, and both enum values kept their value -
 * docs/docs/findings/M2-inline-isset-1202/measure-clean/). The column's DEFAULT is COMPLETED, so a
 * sale an import wrote without a status is COMPLETED or NULL, and both arms are here.
 * `.reverse()` keeps the MongoDB arm byte-identical to what it was ({ isSet: false } first); on
 * PostgreSQL the helper returns one arm and the reverse is a no-op.
 */
export const NOT_VOIDED_SALE: Prisma.PosSaleWhereInput = {
  OR: [...nullOrUnsetArms("status", "PosSale").reverse(), { status: PosSaleStatus.COMPLETED }],
};

/** A Tenant's Shop Account balance: Σ owed on non-voided sales − Σ Shop Account payments. */
export async function getShopAccountBalance(
  db: Prisma.TransactionClient,
  companyId: string,
  tenantId: string,
): Promise<number> {
  // One after the other: this also runs inside transactions.
  const sales = await db.posSale.aggregate({
    where: { companyId, tenantId, isDeleted: false, ...NOT_VOIDED_SALE },
    _sum: { amountOwed: true },
  });
  const payments = await db.posTenantPayment.aggregate({
    where: { companyId, tenantId, isDeleted: false },
    _sum: { amount: true },
  });
  return shopAccountBalance({ owed: sales._sum.amountOwed, paid: payments._sum.amount });
}

/**
 * Every Tenant with (non-voided) Shop sales and their balance, in three
 * queries whatever the number of Tenants.
 */
export async function listShopAccounts(
  db: Prisma.TransactionClient,
  companyId: string,
  options: {
    search?: string | null;
    hasBalance?: boolean;
    /** SECURITY #150: only these Tenants' Shop Accounts (a manager's visible Tenants); undefined = all. */
    onlyTenantIds?: readonly string[];
  } = {},
): Promise<ShopAccountRow[]> {
  const saleSums = await db.posSale.groupBy({
    by: ["tenantId"],
    where: {
      companyId,
      isDeleted: false,
      ...NOT_VOIDED_SALE,
      ...(options.onlyTenantIds ? { tenantId: { in: [...options.onlyTenantIds] } } : {}),
    },
    _sum: { grandTotal: true, amountPaid: true, amountOwed: true },
    _count: { _all: true },
  });
  const tenantIds = saleSums.map((s) => s.tenantId);
  if (tenantIds.length === 0) return [];

  const q = options.search?.trim();
  const [tenants, paymentSums] = await Promise.all([
    db.tenant.findMany({
      where: {
        companyId,
        isDeleted: false,
        id: { in: tenantIds },
        ...(q
          ? {
              OR: [
                { displayName: { contains: q, mode: "insensitive" } },
                { contactEmail: { contains: q, mode: "insensitive" } },
                { contactPhone: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: { id: true, displayName: true, contactEmail: true, contactPhone: true },
    }),
    db.posTenantPayment.groupBy({
      by: ["tenantId"],
      where: { companyId, isDeleted: false, tenantId: { in: tenantIds } },
      _sum: { amount: true },
    }),
  ]);

  const rows = buildShopAccountRows({
    tenants,
    saleSums: saleSums.map((s) => ({
      tenantId: s.tenantId,
      saleCount: (s._count as { _all?: number } | undefined)?._all ?? 0,
      grandTotal: s._sum?.grandTotal ?? null,
      amountPaid: s._sum?.amountPaid ?? null,
      amountOwed: s._sum?.amountOwed ?? null,
    })),
    paymentSums: paymentSums.map((p) => ({ tenantId: p.tenantId, amount: p._sum?.amount ?? null })),
  });
  return options.hasBalance ? rows.filter((r) => r.outstandingBalance > 0) : rows;
}

/**
 * Write the Tenant document so concurrent payments / voids for one Tenant
 * conflict (MongoDB aborts one; it is re-run). Also checks the Tenant.
 */
async function lockShopAccount(
  tx: Prisma.TransactionClient,
  companyId: string,
  tenantId: string,
): Promise<void> {
  const tenant = await tx.tenant.findFirst({
    where: { id: tenantId, companyId, isDeleted: false },
    select: { id: true },
  });
  if (!tenant) throw new ShopSaleRuleError("Tenant not found");
  await tx.tenant.update({ where: { id: tenantId }, data: { updatedAt: new Date() } });
}

export type RecordShopAccountPaymentInput = {
  companyId: string;
  tenantId: string;
  unitId?: string | null;
  amount: unknown;
  paidIntoAccountId: unknown;
  paymentMethodId: unknown;
  paidAt?: unknown;
  notes?: string | null;
  recordedById: string;
  now?: Date;
};

/**
 * A Shop Account payment, inside the caller's transaction: checked against the
 * balance read in this transaction (never more than is owed), posted to the
 * Cash & Bank Account (CREDIT, referenceType SHOP_ACCOUNT_PAYMENT, referenceId
 * = payment id), and saved with its account, method and posting.
 */
export async function recordShopAccountPayment(
  tx: Prisma.TransactionClient,
  input: RecordShopAccountPaymentInput,
): Promise<{ payment: PosTenantPayment; plan: ShopAccountPaymentPlan }> {
  const { companyId, tenantId } = input;
  await lockShopAccount(tx, companyId, tenantId);
  const balance = await getShopAccountBalance(tx, companyId, tenantId);
  const plan = planShopAccountPayment({
    amount: input.amount,
    balance,
    paidIntoAccountId: input.paidIntoAccountId,
    paymentMethodId: input.paymentMethodId,
    paidAt: input.paidAt,
    now: input.now ?? new Date(),
  });

  const method = await tx.paymentMethod.findFirst({
    where: { id: plan.paymentMethodId, companyId, isDeleted: false, isActive: true },
    select: { id: true },
  });
  if (!method) throw new ShopSaleRuleError("Payment method not found or inactive");
  await assertBooksOpenFor(tx, companyId, plan.paidAt, "This Shop Account payment");

  const paymentId = newStockRecordId();
  const [posted] = await postCashAndBank(tx, {
    companyId,
    entries: [{ accountId: plan.paidIntoAccountId, type: "CREDIT", amount: plan.amount }],
    referenceType: CASH_AND_BANK_REFERENCE.SHOP_ACCOUNT_PAYMENT,
    referenceId: paymentId,
    description: "Shop Account payment",
    requireActive: true,
  });

  const payment = await tx.posTenantPayment.create({
    data: {
      id: paymentId,
      companyId,
      tenantId,
      unitId: input.unitId ?? null,
      amount: plan.amount,
      balanceAfter: plan.balanceAfter,
      notes: input.notes ?? null,
      paidAt: plan.paidAt,
      recordedById: input.recordedById,
      paidIntoAccountId: plan.paidIntoAccountId,
      paymentMethodId: plan.paymentMethodId,
      cashAndBankTransactionId: posted?.transactionId ?? null,
    },
  });
  // Dr Cash & Bank / Cr Shop Receivable.
  await postShopAccountPaymentBooks(tx, { companyId, payment });
  return { payment, plan };
}

export type VoidShopSaleInput = {
  companyId: string;
  saleId: string;
  reason: unknown;
  /** An admin (the caller checks `canVoidShopSale`). */
  voidedById: string;
  now?: Date;
};

/**
 * Void a Shop sale (a Reversal), inside the caller's transaction:
 * - each line's stock goes back to the exact batches it came from
 *   (`returnDrawnStock`, sourceType SHOP_SALE_VOID, sourceId = line id);
 * - the amount paid leaves its Cash & Bank Account again (DEBIT,
 *   referenceType SHOP_SALE_VOID, referenceId = sale id);
 * - the sale is marked VOIDED with when, who and why, so its amount owed no
 *   longer counts on the Shop Account. Its amounts and lines are kept.
 * Refused for a sale already voided, without a reason, from before Stock
 * Batches, or whose owed amount the Tenant has already paid off.
 */
export async function voidShopSale(
  tx: Prisma.TransactionClient,
  input: VoidShopSaleInput,
): Promise<{ sale: PosSale; plan: ShopSaleVoidPlan }> {
  const { companyId } = input;
  const sale = await tx.posSale.findFirst({
    where: { id: input.saleId, companyId, isDeleted: false },
  });
  if (!sale) throw new ShopSaleRuleError("Sale not found");
  await assertBooksOpenFor(tx, companyId, sale.soldAt, "This sale");

  await lockShopAccount(tx, companyId, sale.tenantId);

  const lines = await tx.posSaleLineItem.findMany({
    where: { saleId: sale.id, companyId },
    select: { id: true, productId: true },
  });
  const lineIds = lines.map((l) => l.id);
  const draws = lineIds.length
    ? await tx.stockBatchDraw.findMany({
        where: { companyId, sourceType: STOCK_DRAW_SOURCE.SHOP_SALE_LINE, sourceId: { in: lineIds } },
        select: { sourceId: true },
      })
    : [];
  const drawn = new Set(draws.map((d) => d.sourceId));

  const balance = await getShopAccountBalance(tx, companyId, sale.tenantId);
  const plan = planShopSaleVoid({
    sale: {
      status: sale.status ?? null,
      voidedAt: sale.voidedAt ?? null,
      amountPaid: sale.amountPaid,
      amountOwed: sale.amountOwed,
      paidIntoAccountId: sale.paidIntoAccountId ?? null,
      cashAndBankTransactionId: sale.cashAndBankTransactionId ?? null,
      linesWithoutDraws: lines.filter((l) => !drawn.has(l.id)).length,
    },
    reason: input.reason,
    shopAccountBalance: balance,
    now: input.now ?? new Date(),
  });

  for (const line of lines) {
    await returnDrawnStock(tx, {
      companyId,
      kind: "SHOP_PRODUCT",
      itemId: line.productId,
      source: { type: STOCK_DRAW_SOURCE.SHOP_SALE_LINE, id: line.id },
      returnAs: { type: STOCK_DRAW_SOURCE.SHOP_SALE_VOID, id: line.id },
      returnedAt: plan.voidedAt,
    });
  }

  let voidCashAndBankTransactionId: string | null = null;
  if (plan.reverseCash) {
    // A reversal: allowed on a deactivated account, and not blocked by its balance.
    const [posted] = await postCashAndBank(tx, {
      companyId,
      entries: [{ accountId: plan.reverseCash.accountId, type: "DEBIT", amount: plan.reverseCash.amount }],
      referenceType: CASH_AND_BANK_REFERENCE.SHOP_SALE_VOID,
      referenceId: sale.id,
      description: `Shop sale ${sale.saleNumber} voided: ${plan.reason}`,
    });
    voidCashAndBankTransactionId = posted?.transactionId ?? null;
  }

  const updated = await tx.posSale.update({
    where: { id: sale.id },
    data: {
      status: PosSaleStatus.VOIDED,
      voidedAt: plan.voidedAt,
      voidedById: input.voidedById,
      voidReason: plan.reason,
      voidCashAndBankTransactionId,
    },
  });
  // The Reversal of the sale's entry: income, cost, stock and cash / receivable, dated the void.
  await reverseShopSaleBooks(tx, {
    companyId,
    saleId: sale.id,
    date: plan.voidedAt,
    reason: plan.reason,
    createdById: input.voidedById,
  });
  return { sale: updated, plan };
}

