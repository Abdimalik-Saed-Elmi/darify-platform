/**
 * Posting plans for rent money and Owner money (pure, no Prisma): Invoices,
 * Payments, the Owner side of rent, Owner Payouts / Top-ups, Security Deposit
 * settlement and refund, Owner Invoices and their payments.
 *
 * How Owner rent moves through the books:
 *   Invoice   Dr Tenant Receivable        / Cr Uncollected Owner Rent (rent share)
 *   Payment   Dr Cash & Bank            / Cr Tenant Receivable
 *             Dr Uncollected Owner Rent / Cr Owner Funds Payable (rent − fees)
 *                                       / Cr Service Fee Income (fees)
 * The second Payment pair mirrors exactly what the Owner Ledger records for the
 * Payment (rent in, fees out), so Owner Funds Payable always equals the sum of
 * Owner Ledger balances.
 */
import { JournalRuleError, roundMoney } from "./journal-rules";
import type { JournalLineInput } from "./posting-plans";
import type { ChargeAmounts } from "./charge-heads";
import {
  planHeldDepositRefundJournal,
  planHeldDepositReleaseJournal,
  type HeldDepositAccount,
} from "./deposit-posting-plans";

/** Where PM holds a Tenant's Security Deposit (the held-deposit plans: deposit-posting-plans.ts). */
const SECURITY_DEPOSITS_HELD: HeldDepositAccount = { accountKey: "SECURITY_DEPOSITS_HELD" };

const amt = (n: number | null | undefined) => roundMoney(Math.max(0, n ?? 0));

type Dims = { buildingId?: string | null; unitId?: string | null };
const dims = (d: Dims) => ({
  ...(d.buildingId ? { buildingId: d.buildingId } : {}),
  ...(d.unitId ? { unitId: d.unitId } : {}),
});

const nonEmpty = (lines: JournalLineInput[]): JournalLineInput[] | null => {
  const kept = lines.filter((l) => amt(l.debit) > 0 || amt(l.credit) > 0);
  return kept.some((l) => amt(l.debit) > 0) && kept.some((l) => amt(l.credit) > 0) ? kept : null;
};

/** Where an Invoice put its rent: Company income, or held for the Owner until collected. */
export type InvoiceRentSide = "OWNER" | "COMPANY";

// ---------------------------------------------------------------- Invoice

/**
 * Issuing an Invoice: Tenant Receivable for everything it bills, against
 * - rent: Rent Income (Company-owned Unit) or Uncollected Owner Rent (Owner's Unit);
 * - Security Deposit: Security Deposits Held (a liability, never income);
 * - in-house Utility Charges: Utility Income (always the Company's, even on an Owner's Unit).
 */
export function planInvoiceJournal(invoice: {
  charges: ChargeAmounts;
  /** Owner of the Unit, when it is an Owner's Unit. */
  ownerId: string | null;
  unitId?: string | null;
  buildingId?: string | null;
  /** Suppliers' shares of the Utility Charges (supplier-utility-rules), held for them until collected. */
  supplierShares?: { supplierId: string; amount: number }[];
}): JournalLineInput[] | null {
  const c = invoice.charges;
  const rent = amt(c.RENT);
  const deposit = amt(c.SECURITY_DEPOSIT);
  const utilities = amt(amt(c.WATER) + amt(c.ELECTRICITY) + amt(c.WASTE));
  const total = roundMoney(rent + deposit + utilities);
  if (total <= 0) return null;
  const d = dims(invoice);
  let shared = 0;
  const supplierLines: JournalLineInput[] = [];
  for (const s of invoice.supplierShares ?? []) {
    const share = Math.min(amt(s.amount), roundMoney(utilities - shared));
    if (share <= 0) continue;
    shared = roundMoney(shared + share);
    supplierLines.push({ accountKey: "UNCOLLECTED_SUPPLIER_UTILITY", credit: share, supplierId: s.supplierId, ...d });
  }
  return nonEmpty([
    { accountKey: "RENT_RECEIVABLE", debit: total, ...d },
    invoice.ownerId
      ? { accountKey: "UNCOLLECTED_OWNER_RENT", credit: rent, ownerId: invoice.ownerId, ...d }
      : { accountKey: "RENT_INCOME", credit: rent, ...d },
    { accountKey: "SECURITY_DEPOSITS_HELD", credit: deposit, ...d },
    ...supplierLines,
    { accountKey: "UTILITY_INCOME", credit: roundMoney(utilities - shared), ...d },
  ]);
}

// ---------------------------------------------------------------- Payment

/** What the Owner Ledger recorded for a Payment's rent share. */
export type OwnerRentCollection = {
  ownerId: string;
  /** Rent credited to the Owner (the Payment's rent share). */
  rent: number;
  /** Service Fee + other fees taken out of it (Company income). */
  fees: number;
};

/**
 * A Payment clears Tenant Receivable by the amount paid, into the receiving
 * Cash & Bank Account (or out of Security Deposits Held when it is a deposit
 * applied to unpaid rent at move-out, or out of Holding Deposits Held when it is
 * a reservation's holding deposit transferred onto the Lease's deposit Invoice,
 * brief 15 C, R10-R4 (a)). Its rent share on an Owner's Unit then
 * moves to Owner Funds Payable, less the fees, which become Service Fee Income.
 *
 * `invoiceRentSide` says where the Invoice put the rent. If ownership changed
 * in between, the rent is moved across: Rent Income → Owner (Unit became an
 * Owner's) or Uncollected Owner Rent → Rent Income (no Owner any more).
 */
export function planPaymentJournal(payment: {
  amount: number;
  accountId: string;
  fromSecurityDeposit?: boolean | null;
  /**
   * Brief 15 C (R10-R4 (a)): set (the Company's Holding Deposits Held Ledger Account id) when the
   * Payment is a holding deposit transferred from a Reservation (fromHoldingDeposit). It moved no cash.
   */
  holdingDepositAccountId?: string | null;
  rentShare: number;
  invoiceRentSide: InvoiceRentSide;
  ownerCollection: OwnerRentCollection | null;
  unitId?: string | null;
  buildingId?: string | null;
  /** Suppliers' share of the utilities this Payment paid: now owed to them. */
  supplierCollections?: { supplierId: string; amount: number }[];
}): JournalLineInput[] | null {
  const amount = amt(payment.amount);
  if (amount <= 0) return null;
  const d = dims(payment);
  if (payment.fromSecurityDeposit && payment.holdingDepositAccountId) {
    throw new JournalRuleError("A Payment comes from the Security Deposit or from a holding deposit, not both");
  }
  const lines: JournalLineInput[] = [
    payment.fromSecurityDeposit
      ? { accountKey: "SECURITY_DEPOSITS_HELD", debit: amount, ...d }
      : payment.holdingDepositAccountId
        ? { ledgerAccountId: payment.holdingDepositAccountId, debit: amount, ...d }
        : { cashAndBankAccountId: payment.accountId, debit: amount, ...d },
    { accountKey: "RENT_RECEIVABLE", credit: amount, ...d },
  ];
  const held = payment.invoiceRentSide === "OWNER" ? "UNCOLLECTED_OWNER_RENT" : "RENT_INCOME";
  const owner = payment.ownerCollection;
  if (owner && amt(owner.rent) > 0) {
    const rent = amt(owner.rent);
    const fees = amt(owner.fees);
    const net = roundMoney(rent - fees);
    lines.push({ accountKey: held, debit: rent, ownerId: owner.ownerId, ...d });
    // A fixed fee larger than a part payment leaves the Owner owing the difference.
    lines.push(
      net >= 0
        ? { accountKey: "OWNER_FUNDS_PAYABLE", credit: net, ownerId: owner.ownerId, ...d }
        : { accountKey: "OWNER_FUNDS_PAYABLE", debit: -net, ownerId: owner.ownerId, ...d },
    );
    lines.push({ accountKey: "SERVICE_FEE_INCOME", credit: fees, ownerId: owner.ownerId, ...d });
  } else if (payment.invoiceRentSide === "OWNER" && amt(payment.rentShare) > 0) {
    const rent = amt(payment.rentShare);
    lines.push({ accountKey: "UNCOLLECTED_OWNER_RENT", debit: rent, ...d });
    lines.push({ accountKey: "RENT_INCOME", credit: rent, ...d });
  }
  for (const s of payment.supplierCollections ?? []) {
    const moved = amt(s.amount);
    if (moved <= 0) continue;
    lines.push({ accountKey: "UNCOLLECTED_SUPPLIER_UTILITY", debit: moved, supplierId: s.supplierId, ...d });
    lines.push({ accountKey: "OWED_TO_UTILITY_PROVIDERS", credit: moved, supplierId: s.supplierId, ...d });
  }
  return nonEmpty(lines);
}

/**
 * A partial refund: the Payment's entry is reversed in full (the Invoice no longer counts it) but
 * only the refund left the Cash & Bank Account. What was kept belongs to whoever the rent belonged
 * to.
 *
 * THE OWNER'S MONEY, LESS THE FEE (the owner, 18 November 2026, 10:00):
 *
 *   "The 700 that stays is rent collected on somebody else's behalf. It does not become the
 *    company's income because part of the payment went back. The owner is owed the 700, less the
 *    fee on it. The fee is the company's income... The refund reduces the rent collected. It does
 *    not convert the remainder."
 *
 * Until that ruling the whole kept amount was credited to OTHER_INCOME, which overstated the
 * company's profit and - his word for the worse half - meant the owner never saw money that was
 * theirs. The golden master's intent line said "the 140 kept is Other Income", and a declared
 * expectation that encodes a defect is the most expensive kind, because it defends it.
 *
 * `ownerCollection` is the KEPT share of what the Owner was credited for this Payment, scaled from
 * the original collection rather than worked out again - see `refundPaymentInBooks` for why. On a
 * Unit with no Owner the kept money really is the Company's, and that case is unchanged.
 */
export function planRefundKeptJournal(refund: {
  accountId: string;
  paymentAmount: number;
  refundAmount: number;
  ownerCollection?: OwnerRentCollection | null;
  unitId?: string | null;
}): JournalLineInput[] | null {
  const kept = roundMoney(amt(refund.paymentAmount) - amt(refund.refundAmount));
  if (kept <= 0) return null;
  /*
   * THE UNIT, AND NOT YET THE BUILDING, AND THE SIGNATURE SAYS SO.
   *
   * The old single OTHER_INCOME line carried no dimension at all, so the kept money was invisible
   * to a per-unit ledger read until the review pointed it out. The Unit is set here.
   *
   * The Building is NOT, and this took a `buildingId?` parameter for a few hours that NEITHER caller
   * ever passed - a dimension that looked handled in the signature and was null in every row the
   * golden master produced. `FinancialPayment` has no `buildingId`; it would have to be read from
   * the Invoice or the Unit, in the live path and in the catch-up, which is a second change to two
   * money paths and belongs in the lane behind its own review. Taken out rather than left looking
   * done: the neighbouring PAYMENT lines carry `building=`, these carry only `unit=`, and until that
   * read exists a building-level income read will not see this income.
   */
  const d = dims(refund);
  const lines: JournalLineInput[] = [{ cashAndBankAccountId: refund.accountId, debit: kept, ...d }];
  const owner = refund.ownerCollection;
  if (owner && amt(owner.rent) > 0) {
    /*
     * CLAMPED TO WHAT WAS KEPT. Without it, a scaled rent above the kept cash drops the
     * OTHER_INCOME line (it only guards `remainder > 0`), leaving credits above the debit - and
     * `normalizeJournalLines` then throws "The Journal Entry does not balance", rolling the whole
     * refund back with a message the user cannot act on.
     *
     * DEFENSIVE, AND NOT PROVED BY A PLANT: `refundPaymentInBooks` now clamps the same figure at
     * source - it must, or the books and the Owner Ledger disagree by the clamped cent - so nothing
     * reaches here unclamped and removing this line reddens nothing. It stays for a direct caller of
     * the plan, and it says so rather than implying a proof it does not have.
     */
    const rent = Math.min(amt(owner.rent), kept);
    const fees = amt(owner.fees);
    const net = roundMoney(rent - fees);
    // A fixed fee larger than the kept rent leaves the Owner owing the difference, exactly as it
    // does on a part payment in `planPaymentJournal`.
    lines.push(
      net >= 0
        ? { accountKey: "OWNER_FUNDS_PAYABLE", credit: net, ownerId: owner.ownerId, ...d }
        : { accountKey: "OWNER_FUNDS_PAYABLE", debit: -net, ownerId: owner.ownerId, ...d },
    );
    if (fees > 0) lines.push({ accountKey: "SERVICE_FEE_INCOME", credit: fees, ownerId: owner.ownerId, ...d });
    // Whatever the Payment covered that was not the Owner's rent - utilities, a deposit - stays the
    // Company's, as it was before the rent reached the Owner at all.
    const remainder = roundMoney(kept - rent);
    if (remainder > 0) lines.push({ accountKey: "OTHER_INCOME", credit: remainder, ...d });
    return nonEmpty(lines);
  }
  lines.push({ accountKey: "OTHER_INCOME", credit: kept, ...d });
  return nonEmpty(lines);
}

// ---------------------------------------------------------- Owner money

/** Owner Payout: Owner Funds Payable down, the money leaves the Cash & Bank Account. */
export function planOwnerPayoutJournal(p: {
  ownerId: string;
  accountId: string;
  amount: number;
}): JournalLineInput[] | null {
  const amount = amt(p.amount);
  if (amount <= 0) return null;
  return [
    { accountKey: "OWNER_FUNDS_PAYABLE", debit: amount, ownerId: p.ownerId },
    { cashAndBankAccountId: p.accountId, credit: amount },
  ];
}

/** Owner Top-up: money lands in the Cash & Bank Account and is owed to the Owner. */
export function planOwnerTopUpJournal(p: {
  ownerId: string;
  accountId: string;
  amount: number;
}): JournalLineInput[] | null {
  const amount = amt(p.amount);
  if (amount <= 0) return null;
  return [
    { cashAndBankAccountId: p.accountId, debit: amount },
    { accountKey: "OWNER_FUNDS_PAYABLE", credit: amount, ownerId: p.ownerId },
  ];
}

// ------------------------------------------------------ Security Deposit

/**
 * Move-out deductions kept from a Security Deposit (the unpaid-rent part is
 * recorded as Payments "from security deposit" and posts with them):
 * damages go to the Owner (Owner Funds Payable) on an Owner's Unit, otherwise
 * they are the Company's; cleaning and other deductions are the Company's.
 */
export function planDepositSettlementJournal(s: {
  damages: number;
  /** Owner credited with the damage deduction (null: the Company keeps it). */
  damagesOwnerId: string | null;
  retainedByCompany: number;
  unitId?: string | null;
  buildingId?: string | null;
}): JournalLineInput[] | null {
  const d = dims(s);
  const damages = amt(s.damages);
  return planHeldDepositReleaseJournal({
    held: SECURITY_DEPOSITS_HELD,
    dims: d,
    credits: [
      s.damagesOwnerId
        ? { accountKey: "OWNER_FUNDS_PAYABLE", credit: damages, ownerId: s.damagesOwnerId, ...d }
        : { accountKey: "OTHER_INCOME", credit: damages, ...d },
      { accountKey: "OTHER_INCOME", credit: amt(s.retainedByCompany), ...d },
    ],
  });
}

/** Refunding a Security Deposit to the Tenant: Security Deposits Held down, cash out. */
export function planSecurityDepositRefundJournal(r: {
  accountId: string;
  amount: number;
  unitId?: string | null;
  buildingId?: string | null;
}): JournalLineInput[] | null {
  return planHeldDepositRefundJournal({
    held: SECURITY_DEPOSITS_HELD,
    accountId: r.accountId,
    amount: r.amount,
    dims: dims(r),
  });
}

// --------------------------------------------------------- Owner Invoice

/** Issuing an Owner Invoice: Owner Receivable against Owner Service Charge Income, per Unit. */
export function planOwnerInvoiceJournal(inv: {
  ownerId: string;
  lines: { amount: number; unitId?: string | null; buildingId?: string | null }[];
}): JournalLineInput[] | null {
  const credits: JournalLineInput[] = inv.lines
    .filter((l) => amt(l.amount) > 0)
    .map((l) => ({
      accountKey: "OWNER_SERVICE_CHARGE_INCOME",
      credit: amt(l.amount),
      ownerId: inv.ownerId,
      ...dims(l),
    }));
  const total = roundMoney(credits.reduce((s, l) => s + (l.credit ?? 0), 0));
  if (total <= 0) return null;
  return [{ accountKey: "OWNER_RECEIVABLE", debit: total, ownerId: inv.ownerId }, ...credits];
}

/**
 * An Owner Invoice Payment clears Owner Receivable, either from a Cash & Bank
 * Account or from the Owner's Owner Ledger balance (Owner Funds Payable down).
 */
export function planOwnerInvoicePaymentJournal(p: {
  source: "ACCOUNT" | "OWNER_BALANCE";
  accountId?: string | null;
  ownerId: string;
  amount: number;
}): JournalLineInput[] | null {
  const amount = amt(p.amount);
  if (amount <= 0) return null;
  if (p.source === "ACCOUNT" && !p.accountId) return null;
  return [
    p.source === "OWNER_BALANCE"
      ? { accountKey: "OWNER_FUNDS_PAYABLE", debit: amount, ownerId: p.ownerId }
      : { cashAndBankAccountId: p.accountId!, debit: amount },
    { accountKey: "OWNER_RECEIVABLE", credit: amount, ownerId: p.ownerId },
  ];
}
