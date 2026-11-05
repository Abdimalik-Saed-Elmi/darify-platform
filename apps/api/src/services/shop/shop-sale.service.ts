import type { PosSale, Prisma } from "@prisma/client";
import { postCashAndBank } from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE } from "@/services/financial/cash-and-bank-rules";
import {
  drawStock,
  newStockRecordId,
  STOCK_DRAW_SOURCE,
} from "@/services/stock/stock.service";
import { roundMoney, StockRuleError, type DrawAllocation } from "@/services/stock/stock-rules";
import { assertBooksOpenFor } from "@/services/books/books.service";
import { postShopSaleBooks } from "@/services/books/stock-postings.service";
import { allocateSaleNumber } from "./sale-number.service";
import {
  planShopSale,
  ShopSaleRuleError,
  type ShopSaleInput,
  type ShopSalePlan,
} from "./shop-sale-rules";

/**
 * A Shop sale at the till, inside the caller's stock transaction, so the
 * sale, its stock and its money land together or not at all:
 *
 *   await ensureSaleCounter(prisma, companyId);
 *   const result = await withStockTransaction((tx) => recordShopSale(tx, { ... }));
 *
 * - The same product twice is one line; prices are the selling prices.
 * - Each line draws its stock oldest batch first (StockBatchDraw sourceType
 *   SHOP_SALE_LINE, sourceId = the line id) and records that cost on the line.
 *   Cost is for the books and the product pages only — never the Sale screen
 *   or the Receipt.
 * - The amount paid lands in the "Paid into" Cash & Bank Account
 *   (AccountTransaction referenceType SHOP_SALE, referenceId = sale id); the
 *   rest is owed on the Tenant's Shop Account.
 * - The sale number comes from the Company's counter, so concurrent sales never
 *   share one; concurrent sales of one product conflict on the product write
 *   and one is re-run, so stock is never sold twice.
 *
 * Ticket 08's void reads the line draws and `cashAndBankTransactionId` to put
 * the stock back in its batches and take the money out again.
 */

export type RecordShopSaleInput = {
  companyId: string;
  tenantId: string;
  unitId: string;
  cashierId: string;
  soldAt: Date;
  notes?: string | null;
  sale: ShopSaleInput;
  /** Whether the cashier may give a discount (`canGiveShopDiscount`). */
  canDiscount?: boolean;
};

export type RecordedShopSaleLine = {
  id: string;
  productId: string;
  quantity: number;
  /** Σ batch cost (cost-missing batches count 0). */
  totalCost: number;
  costMissing: boolean;
  draws: DrawAllocation[];
};

export type RecordShopSaleResult = {
  sale: PosSale;
  plan: ShopSalePlan;
  lines: RecordedShopSaleLine[];
  cashAndBankTransactionId: string | null;
};

const notEnoughStock = /^Not enough stock/;

export async function recordShopSale(
  tx: Prisma.TransactionClient,
  input: RecordShopSaleInput,
): Promise<RecordShopSaleResult> {
  const { companyId } = input;

  const requestedIds = Array.isArray(input.sale.lines)
    ? (input.sale.lines as Record<string, unknown>[])
        .map((l) => l?.productId ?? l?.itemId)
        .filter((id): id is string => typeof id === "string" && !!id)
    : [];
  const products = requestedIds.length
    ? await tx.saleProduct.findMany({
        where: { id: { in: [...new Set(requestedIds)] }, companyId, isDeleted: false, isActive: true },
        select: { id: true, name: true, sellingPrice: true, categoryId: true },
      })
    : [];
  const plan = planShopSale(input.sale, products, { canDiscount: input.canDiscount });
  await assertBooksOpenFor(tx, companyId, input.soldAt, "This sale");

  if (plan.paymentMethodId) {
    const method = await tx.paymentMethod.findFirst({
      where: { id: plan.paymentMethodId, companyId, isDeleted: false, isActive: true },
      select: { id: true },
    });
    if (!method) throw new ShopSaleRuleError("Payment method not found or inactive");
  }

  const categoryIds = [...new Set(products.map((p) => p.categoryId))];
  const categories = await tx.saleProductCategory.findMany({
    where: { id: { in: categoryIds }, companyId },
    select: { id: true, name: true },
  });
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const productById = new Map(products.map((p) => [p.id, p]));

  const saleNumber = await allocateSaleNumber(tx, companyId);
  const saleId = newStockRecordId();

  const lines: RecordedShopSaleLine[] = [];
  for (const line of plan.lines) {
    const id = newStockRecordId();
    let draw;
    try {
      draw = await drawStock(tx, {
        companyId,
        kind: "SHOP_PRODUCT",
        itemId: line.productId,
        quantity: line.quantity,
        source: { type: STOCK_DRAW_SOURCE.SHOP_SALE_LINE, id },
        drawnAt: input.soldAt,
      });
    } catch (err) {
      if (err instanceof StockRuleError && notEnoughStock.test(err.message)) {
        throw new StockRuleError(
          err.message.replace(notEnoughStock, `Not enough stock of ${line.itemName}`),
        );
      }
      throw err;
    }
    lines.push({
      id,
      productId: line.productId,
      quantity: line.quantity,
      totalCost: roundMoney(
        draw.allocations.reduce((s, a) => s + (a.costMissing ? 0 : a.cost), 0),
      ),
      costMissing: draw.hasMissingCost,
      draws: draw.allocations,
    });
  }

  let cashAndBankTransactionId: string | null = null;
  if (plan.amountPaid > 0 && plan.paidIntoAccountId) {
    const [posted] = await postCashAndBank(tx, {
      companyId,
      entries: [{ accountId: plan.paidIntoAccountId, type: "CREDIT", amount: plan.amountPaid }],
      referenceType: CASH_AND_BANK_REFERENCE.SHOP_SALE,
      referenceId: saleId,
      description: `Shop sale ${saleNumber}`,
      requireActive: true,
    });
    cashAndBankTransactionId = posted?.transactionId ?? null;
  } else if (plan.paidIntoAccountId) {
    // A $0 paid sale: nothing to post, but the account must still be a real, active one.
    const account = await tx.account.findFirst({
      where: { id: plan.paidIntoAccountId, companyId, isDeleted: false, isActive: true },
      select: { id: true },
    });
    if (!account) throw new ShopSaleRuleError("Cash & Bank Account not found or inactive");
  }

  const sale = await tx.posSale.create({
    data: {
      id: saleId,
      companyId,
      saleNumber,
      tenantId: input.tenantId,
      unitId: input.unitId,
      cashierId: input.cashierId,
      grandTotal: plan.grandTotal,
      subtotal: plan.subtotal,
      discountAmount: plan.discountAmount,
      amountPaid: plan.amountPaid,
      amountOwed: plan.amountOwed,
      paymentStatus: plan.paymentStatus,
      notes: input.notes ?? null,
      soldAt: input.soldAt,
      paidIntoAccountId: plan.paidIntoAccountId,
      paymentMethodId: plan.paymentMethodId,
      cashAndBankTransactionId,
    },
  });

  const recorded = new Map(lines.map((l) => [l.productId, l]));
  await tx.posSaleLineItem.createMany({
    data: plan.lines.map((l) => {
      const r = recorded.get(l.productId)!;
      return {
        id: r.id,
        companyId,
        saleId,
        productId: l.productId,
        itemName: l.itemName,
        itemSku: null,
        categoryName: categoryName.get(productById.get(l.productId)!.categoryId) ?? "",
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        lineTotal: l.lineTotal,
        totalCost: r.totalCost,
        costMissing: r.costMissing,
      };
    }),
  });
  // Shop Sales (net of discount) against Cash & Bank / Shop Receivable; batch cost to Cost of Shop Sales.
  await postShopSaleBooks(tx, { companyId, saleId });

  return { sale, plan, lines, cashAndBankTransactionId };
}
