/** Pure Supplier rules (no Prisma). A Supplier is a business the Company buys stock or services from. */

/** A rule the user broke (shown to them as a 400). */
export class SupplierRuleError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "SupplierRuleError";
  }
}

export function supplierRuleMessage(err: unknown): string | null {
  return err instanceof SupplierRuleError ? err.message : null;
}

const MAX_NAME = 120;
const clean = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();

/** Two names are the same Supplier when they match ignoring case and spacing. */
export const supplierNameKey = (name: string) => clean(name).toLowerCase();

export type SupplierFields = {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function planSupplier(input: {
  name?: unknown;
  phone?: unknown;
  email?: unknown;
  address?: unknown;
  notes?: unknown;
}): SupplierFields {
  const name = clean(input.name);
  if (!name) throw new SupplierRuleError("Supplier name is required");
  if (name.length > MAX_NAME) {
    throw new SupplierRuleError(`Supplier name must be at most ${MAX_NAME} characters`);
  }
  const phone = clean(input.phone) || null;
  const email = clean(input.email).toLowerCase() || null;
  if (email && !EMAIL_RE.test(email)) throw new SupplierRuleError("Enter a valid email address");
  const address = clean(input.address) || null;
  const notes = String(input.notes ?? "").trim() || null;
  return { name, phone, email, address, notes };
}

// ------------------------------------------------------------ Supplier Bills

const round2 = (n: number) => Math.round(n * 100) / 100;
const DAY_MS = 24 * 60 * 60 * 1000;

const toAmount = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
};

const toDay = (v: unknown, what: string): Date | null => {
  if (v === null || v === undefined || v === "") return null;
  const raw = String(v).trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) throw new SupplierRuleError(`${what} must be a date (YYYY-MM-DD)`);
  const d = new Date(raw.length === 10 ? `${raw}T00:00:00.000Z` : raw);
  if (Number.isNaN(d.getTime())) throw new SupplierRuleError(`${what} is not a real date`);
  return d;
};

export type SupplierBillFields = {
  description: string;
  reference: string | null;
  billDate: Date;
  dueDate: Date | null;
  totalAmount: number;
  categoryId: string;
  buildingId: string | null;
  unitId: string | null;
  notes: string | null;
};

/** A new Supplier Bill: what was bought, when, how much, and which Expense Category it costs. */
export function planSupplierBill(
  input: {
    description?: unknown;
    reference?: unknown;
    billDate?: unknown;
    dueDate?: unknown;
    amount?: unknown;
    categoryId?: unknown;
    buildingId?: unknown;
    unitId?: unknown;
    notes?: unknown;
  },
  now = new Date(),
): SupplierBillFields {
  const description = clean(input.description);
  if (!description) throw new SupplierRuleError("Say what the bill is for");
  if (description.length > 200) throw new SupplierRuleError("The description is at most 200 characters");
  const amount = toAmount(input.amount);
  if (amount === null || round2(amount) <= 0) throw new SupplierRuleError("Enter the bill amount (more than zero)");
  if (round2(amount) !== amount) throw new SupplierRuleError("The bill amount must be a number with at most two decimals");
  const categoryId = clean(input.categoryId);
  if (!categoryId) throw new SupplierRuleError("Choose the Expense Category the bill is for");
  const billDate = toDay(input.billDate, "The bill date") ?? now;
  if (billDate.getTime() > now.getTime() + DAY_MS) throw new SupplierRuleError("The bill date cannot be in the future");
  const dueDate = toDay(input.dueDate, "The due date");
  if (dueDate && dueDate.getTime() < billDate.getTime() - DAY_MS) {
    throw new SupplierRuleError("The due date cannot be before the bill date");
  }
  return {
    description,
    reference: clean(input.reference) || null,
    billDate,
    dueDate,
    totalAmount: round2(amount),
    categoryId,
    buildingId: clean(input.buildingId) || null,
    unitId: clean(input.unitId) || null,
    notes: String(input.notes ?? "").trim() || null,
  };
}

/** A payment on a Supplier Bill: more than zero, never more than its balance, from a Cash & Bank Account. */
export function planSupplierPayment(
  bill: { status: string; balance: number },
  input: { amount?: unknown; accountId?: unknown },
  formatMoney: (n: number) => string = (n) => n.toFixed(2),
): { amount: number; balanceAfter: number } {
  if (bill.status === "CANCELLED") throw new SupplierRuleError("This bill is cancelled");
  if (bill.status === "PAID" || round2(bill.balance) <= 0) throw new SupplierRuleError("This bill is already paid");
  if (!clean(input.accountId)) throw new SupplierRuleError("Choose the Cash & Bank Account it is paid from");
  const typed = toAmount(input.amount) ?? 0;
  // In cents, or refused (never rounded): 100.005 would otherwise leave the Cash & Bank Account as 100.01.
  if (round2(typed) !== typed) throw new SupplierRuleError("The amount must be a number with at most two decimals");
  const amount = typed;
  if (amount <= 0) throw new SupplierRuleError("Enter an amount more than zero");
  if (amount > round2(bill.balance)) {
    throw new SupplierRuleError(`The amount is more than the balance of ${formatMoney(round2(bill.balance))}`);
  }
  return { amount, balanceAfter: round2(bill.balance - amount) };
}

/**
 * A Supplier Payout: paid out of what the Supplier's utility share collected less what was paid out (`payable`),
 * never more, from a Cash & Bank Account. Refused when nothing is payable.
 */
export function planSupplierPayout(
  payable: number,
  input: { amount?: unknown; accountId?: unknown },
  formatMoney: (n: number) => string = (n) => n.toFixed(2),
): { amount: number; balanceAfter: number } {
  // The typed amount is checked first: more than two decimals is refused whatever is payable.
  const typed = toAmount(input.amount);
  if (typed !== null && round2(typed) !== typed) throw new SupplierRuleError("The amount must be a number with at most two decimals");
  if (round2(payable) <= 0) throw new SupplierRuleError("Nothing is payable to this Supplier");
  return planSupplierPayment({ status: "UNPAID", balance: payable }, input, formatMoney);
}

/** Next bill number: SB-0001, SB-0002… after the highest one used. */
export function nextSupplierBillNumber(existing: string[]): string {
  const max = existing.reduce((m, n) => {
    const k = /^SB-(\d+)$/.exec(n);
    return k ? Math.max(m, Number(k[1])) : m;
  }, 0);
  return `SB-${String(max + 1).padStart(4, "0")}`;
}

/** What a Supplier is owed and has been paid, from its bills and payments. */
export function supplierTotals(input: {
  bills: { totalAmount: number; balance: number; status: string; dueDate: Date | null }[];
  payments: { amount: number }[];
  paidAtPurchase: number;
  now?: Date;
}) {
  const live = input.bills.filter((b) => b.status !== "CANCELLED");
  const dayKey = (d: Date) => d.toISOString().slice(0, 10);
  const today = dayKey(input.now ?? new Date());
  const billed = round2(live.reduce((s, b) => s + b.totalAmount, 0));
  const outstanding = round2(live.reduce((s, b) => s + b.balance, 0));
  const overdue = round2(
    live.filter((b) => b.balance > 0 && b.dueDate && dayKey(b.dueDate) < today).reduce((s, b) => s + b.balance, 0),
  );
  const paid = round2(input.payments.reduce((s, p) => s + p.amount, 0));
  return {
    billed,
    paid,
    outstanding,
    overdue,
    openBills: live.filter((b) => b.balance > 0).length,
    paidAtPurchase: round2(input.paidAtPurchase),
    totalBought: round2(billed + input.paidAtPurchase),
  };
}
