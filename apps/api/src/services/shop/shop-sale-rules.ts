/**
 * Pure Shop sale rules (no Prisma): what a sale at the till is, before any
 * stock or money moves.
 *
 * - The same product twice in one sale is one line (quantities added).
 * - Each line is priced at the Shop Product's selling price. Cost is never
 *   part of the plan: it comes from the Stock Batches the line draws from.
 * - Paid: the whole total lands in a Cash & Bank Account ("Paid into") by a
 *   payment method. Part paid: more than zero and less than the total, also
 *   into a Cash & Bank Account; the rest goes on the Tenant's Shop Account.
 *   Shop Account: nothing paid now, everything owed.
 * - A discount (only from a user allowed to give one) comes off the subtotal;
 *   the total, the amount paid and the amount owed are all net of it.
 */
import { PosSalePaymentStatus } from "@prisma/client";

/** A rule the cashier broke (shown to them as a 400). */
export class ShopSaleRuleError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "ShopSaleRuleError";
  }
}

export function shopSaleRuleMessage(err: unknown): string | null {
  return err instanceof ShopSaleRuleError ? err.message : null;
}

const roundMoney = (n: number) => Math.round(n * 100) / 100;
const roundQuantity = (n: number) => Math.round(n * 1e6) / 1e6;

const parseNumber = (value: unknown): number | null => {
  if (value === undefined || value === null || value === "") return null;
  const n = typeof value === "string" ? Number(value.trim()) : Number(value);
  return Number.isFinite(n) ? n : null;
};

const optionalId = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

export type SaleLineInput = { productId: string; quantity: number };

/**
 * The cart as sent (`{ productId | itemId, quantity }[]`), checked and with the
 * same product combined into one line, in first-seen order.
 */
export function mergeSaleLines(raw: unknown): SaleLineInput[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ShopSaleRuleError("At least one line item is required");
  }
  const merged = new Map<string, number>();
  for (const line of raw as Record<string, unknown>[]) {
    const productId = optionalId(line?.productId) ?? optionalId(line?.itemId);
    const quantity = parseNumber(line?.quantity);
    if (!productId || quantity === null || !(quantity > 0)) {
      throw new ShopSaleRuleError("Each line item must have a valid product and quantity");
    }
    merged.set(productId, roundQuantity((merged.get(productId) ?? 0) + quantity));
  }
  return [...merged].map(([productId, quantity]) => ({ productId, quantity }));
}

export type SaleProductForPlan = { id: string; name: string; sellingPrice: number };

export type ShopSalePlanLine = {
  productId: string;
  itemName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export type ShopSalePlan = {
  lines: ShopSalePlanLine[];
  /** Σ line totals before the discount. */
  subtotal: number;
  /** 0 when there is none. */
  discountAmount: number;
  /** subtotal - discountAmount: what the Tenant pays. */
  grandTotal: number;
  paymentStatus: PosSalePaymentStatus;
  amountPaid: number;
  amountOwed: number;
  /** Cash & Bank Account (Account.id) the amount paid lands in; null for a Shop Account sale. */
  paidIntoAccountId: string | null;
  paymentMethodId: string | null;
};

export type ShopSaleInput = {
  lines: unknown;
  paymentStatus: unknown;
  amountPaid?: unknown;
  paidIntoAccountId?: unknown;
  paymentMethodId?: unknown;
  /** Discount off the subtotal, in money. */
  discount?: unknown;
};

export type ShopSalePlanOptions = {
  /** Whether the user may give a discount (see shop-permissions.ts). */
  canDiscount?: boolean;
};

/** The discount, checked: zero or more, no more than the subtotal, only if allowed. */
export function planDiscount(raw: unknown, subtotal: number, canDiscount: boolean): number {
  if (raw === undefined || raw === null || raw === "") return 0;
  const n = parseNumber(raw);
  if (n === null || n < 0) throw new ShopSaleRuleError("Discount must be zero or more");
  if (roundMoney(n) !== n) throw new ShopSaleRuleError("Discount must be a number with at most two decimals");
  const discount = n;
  if (discount === 0) return 0;
  if (!canDiscount) throw new ShopSaleRuleError("You are not allowed to give a discount");
  if (discount > subtotal) throw new ShopSaleRuleError("Discount cannot be more than the subtotal");
  return discount;
}

/**
 * Plan a sale from the cart and the active Shop Products it names (as read in
 * the sale's transaction). Throws ShopSaleRuleError when the sale is not valid.
 */
export function planShopSale(
  input: ShopSaleInput,
  products: SaleProductForPlan[],
  options: ShopSalePlanOptions = {},
): ShopSalePlan {
  const status = String(input.paymentStatus ?? "") as PosSalePaymentStatus;
  if (!Object.values(PosSalePaymentStatus).includes(status)) {
    throw new ShopSaleRuleError("Invalid payment status");
  }

  const merged = mergeSaleLines(input.lines);
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines: ShopSalePlanLine[] = merged.map((line) => {
    const product = byId.get(line.productId);
    if (!product) throw new ShopSaleRuleError("One or more products are invalid or inactive");
    const unitPrice = Math.max(0, product.sellingPrice);
    return {
      productId: product.id,
      itemName: product.name,
      quantity: line.quantity,
      unitPrice,
      lineTotal: roundMoney(unitPrice * line.quantity),
    };
  });
  const subtotal = roundMoney(lines.reduce((s, l) => s + l.lineTotal, 0));
  const discountAmount = planDiscount(input.discount, subtotal, !!options.canDiscount);
  const grandTotal = roundMoney(subtotal - discountAmount);

  if (status === PosSalePaymentStatus.CUSTOMER_ACCOUNT) {
    return {
      lines,
      subtotal,
      discountAmount,
      grandTotal,
      paymentStatus: status,
      amountPaid: 0,
      amountOwed: grandTotal,
      paidIntoAccountId: null,
      paymentMethodId: null,
    };
  }

  let amountPaid = grandTotal;
  if (status === PosSalePaymentStatus.PARTIAL_PAID) {
    const paid = parseNumber(input.amountPaid);
    if (paid !== null && roundMoney(paid) !== paid) {
      throw new ShopSaleRuleError("Part paid must be a number with at most two decimals");
    }
    const rounded = paid;
    if (rounded === null || !(rounded > 0) || !(rounded < grandTotal)) {
      throw new ShopSaleRuleError("Part paid must be more than zero and less than the total");
    }
    amountPaid = rounded;
  }

  const paidIntoAccountId = optionalId(input.paidIntoAccountId);
  if (!paidIntoAccountId) {
    throw new ShopSaleRuleError('Choose the Cash & Bank Account it was "Paid into"');
  }
  const paymentMethodId = optionalId(input.paymentMethodId);
  if (!paymentMethodId) throw new ShopSaleRuleError("Choose the payment method");

  return {
    lines,
    subtotal,
    discountAmount,
    grandTotal,
    paymentStatus: status,
    amountPaid,
    amountOwed: roundMoney(grandTotal - amountPaid),
    paidIntoAccountId,
    paymentMethodId,
  };
}

/** "POS-00042": five digits, more once a Company passes 99,999 sales. */
export function formatSaleNumber(n: number): string {
  return `POS-${String(n).padStart(5, "0")}`;
}
