/**
 * Pure Shop Account rules (no Prisma).
 *
 * A Tenant's Shop Account balance is what they still owe on Shop sales:
 * Σ amountOwed of their sales that are not voided, minus Σ their Shop Account
 * payments. A payment lands in a Cash & Bank Account by a payment method and
 * can never be more than the balance.
 *
 * Voiding a sale (a Reversal) takes its amount paid out of the Cash & Bank
 * Account again and stops its amount owed counting on the Shop Account. If the
 * Tenant has already paid that owed amount off, voiding would leave the Shop
 * Account in credit, which has no refund path, so the void is refused.
 */
import { ShopSaleRuleError } from "./shop-sale-rules";

const roundMoney = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => `$${n.toFixed(2)}`;

const parseNumber = (value: unknown): number | null => {
  if (value === undefined || value === null || value === "") return null;
  const n = typeof value === "string" ? Number(value.trim()) : Number(value);
  return Number.isFinite(n) ? n : null;
};

const optionalId = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** Owed on (non-voided) sales minus paid on the Shop Account, to the cent. */
export function shopAccountBalance(sums: { owed: number | null; paid: number | null }): number {
  const balance = roundMoney((sums.owed ?? 0) - (sums.paid ?? 0));
  return balance === 0 ? 0 : balance; // no -0
}

export type ShopAccountPaymentPlan = {
  amount: number;
  balanceAfter: number;
  paidIntoAccountId: string;
  paymentMethodId: string;
  paidAt: Date;
};

/** Allow a few minutes of clock difference between the browser and the server. */
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

export function planShopAccountPayment(input: {
  amount: unknown;
  /** The Shop Account balance as read in the payment's transaction. */
  balance: number;
  paidIntoAccountId: unknown;
  paymentMethodId: unknown;
  paidAt?: unknown;
  now: Date;
}): ShopAccountPaymentPlan {
  const n = parseNumber(input.amount);
  // In cents, or refused (never rounded).
  if (n !== null && roundMoney(n) !== n) throw new ShopSaleRuleError("Payment amount must be a number with at most two decimals");
  const amount = n;
  if (amount === null || !(amount > 0)) {
    throw new ShopSaleRuleError("Payment amount must be greater than zero");
  }
  const balance = Math.max(0, input.balance);
  if (amount > balance) {
    throw new ShopSaleRuleError(
      `Payment cannot be more than the ${money(balance)} owed on the Shop Account`,
    );
  }
  const paidIntoAccountId = optionalId(input.paidIntoAccountId);
  if (!paidIntoAccountId) {
    throw new ShopSaleRuleError('Choose the Cash & Bank Account it was "Paid into"');
  }
  const paymentMethodId = optionalId(input.paymentMethodId);
  if (!paymentMethodId) throw new ShopSaleRuleError("Choose the payment method");

  let paidAt = input.now;
  if (input.paidAt !== undefined && input.paidAt !== null && input.paidAt !== "") {
    const t = Date.parse(String(input.paidAt));
    if (Number.isNaN(t)) throw new ShopSaleRuleError("Invalid payment date");
    if (t > input.now.getTime() + FUTURE_TOLERANCE_MS) {
      throw new ShopSaleRuleError("Payment date cannot be in the future");
    }
    paidAt = new Date(t);
  }

  return {
    amount,
    balanceAfter: roundMoney(balance - amount),
    paidIntoAccountId,
    paymentMethodId,
    paidAt,
  };
}

export type ShopAccountTenant = {
  id: string;
  displayName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
};

export type ShopAccountSaleSums = {
  tenantId: string;
  saleCount: number;
  grandTotal: number | null;
  amountPaid: number | null;
  amountOwed: number | null;
};

export type ShopAccountRow = {
  tenant: ShopAccountTenant;
  saleCount: number;
  totalSales: number;
  totalPaidOnSales: number;
  totalOwedOnSales: number;
  totalPayments: number;
  outstandingBalance: number;
};

/**
 * The Shop Accounts list from per-Tenant sums (one groupBy over sales, one over
 * payments), sorted by Tenant name. Only Tenants with sales get a row.
 */
export function buildShopAccountRows(input: {
  tenants: ShopAccountTenant[];
  saleSums: ShopAccountSaleSums[];
  paymentSums: { tenantId: string; amount: number | null }[];
}): ShopAccountRow[] {
  const sales = new Map(input.saleSums.map((s) => [s.tenantId, s]));
  const paid = new Map<string, number>();
  for (const p of input.paymentSums) paid.set(p.tenantId, (paid.get(p.tenantId) ?? 0) + (p.amount ?? 0));

  return input.tenants
    .filter((t) => sales.has(t.id))
    .map((tenant) => {
      const s = sales.get(tenant.id)!;
      const totalPayments = roundMoney(paid.get(tenant.id) ?? 0);
      return {
        tenant,
        saleCount: s.saleCount,
        totalSales: roundMoney(s.grandTotal ?? 0),
        totalPaidOnSales: roundMoney(s.amountPaid ?? 0),
        totalOwedOnSales: roundMoney(s.amountOwed ?? 0),
        totalPayments,
        outstandingBalance: Math.max(0, shopAccountBalance({ owed: s.amountOwed, paid: totalPayments })),
      };
    })
    .sort(
      (a, b) =>
        (a.tenant.displayName ?? "").localeCompare(b.tenant.displayName ?? "") ||
        (a.tenant.id < b.tenant.id ? -1 : 1),
    );
}

export type VoidableSale = {
  status: "COMPLETED" | "VOIDED" | null;
  voidedAt: Date | null;
  amountPaid: number;
  amountOwed: number;
  paidIntoAccountId: string | null;
  cashAndBankTransactionId: string | null;
  /** Lines with no Stock Batch draws (sold before Stock Batches). */
  linesWithoutDraws: number;
};

export type ShopSaleVoidPlan = {
  reason: string;
  voidedAt: Date;
  /** The amount paid, taken out of the Cash & Bank Account it went into (DEBIT). */
  reverseCash: { accountId: string; amount: number } | null;
  /** What stops counting on the Tenant's Shop Account. */
  owedRemoved: number;
  shopAccountBalanceAfter: number;
};

export function planShopSaleVoid(input: {
  sale: VoidableSale;
  reason: unknown;
  /** The Tenant's Shop Account balance as read in the void's transaction. */
  shopAccountBalance: number;
  now: Date;
}): ShopSaleVoidPlan {
  const { sale } = input;
  if (sale.status === "VOIDED" || sale.voidedAt) {
    throw new ShopSaleRuleError("This sale is already voided");
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) throw new ShopSaleRuleError("A reason is required to void a sale");
  if (sale.linesWithoutDraws > 0) {
    throw new ShopSaleRuleError(
      "This sale was recorded before Stock Batches, so its stock cannot be returned to batches; it cannot be voided",
    );
  }

  const owedRemoved = roundMoney(Math.max(0, sale.amountOwed));
  const after = roundMoney(input.shopAccountBalance - owedRemoved);
  if (after < 0) {
    const alreadyPaid = roundMoney(Math.min(owedRemoved, -after));
    throw new ShopSaleRuleError(
      `Cannot void: the Tenant has already paid ${money(alreadyPaid)} of this sale's ${money(owedRemoved)} on their Shop Account, so voiding would leave the Shop Account in credit`,
    );
  }

  const reverseCash =
    sale.amountPaid > 0 && sale.paidIntoAccountId && sale.cashAndBankTransactionId
      ? { accountId: sale.paidIntoAccountId, amount: roundMoney(sale.amountPaid) }
      : null;

  return {
    reason,
    voidedAt: input.now,
    reverseCash,
    owedRemoved,
    shopAccountBalanceAfter: after === 0 ? 0 : after,
  };
}
