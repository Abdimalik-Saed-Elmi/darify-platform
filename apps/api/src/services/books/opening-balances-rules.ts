/**
 * Opening Balances (pure, no Prisma): what each Opening Balance line is worth
 * at the Books Start Date, and the one balanced opening Journal Entry the
 * admin's confirmed amounts become, with the difference to Opening Balances
 * equity.
 *
 * Two ways a line is pre-filled (opening-balances.service.ts):
 * - From documents dated before the Books Start Date (Invoices, Owner
 *   Invoices, Bulk Utility Bills, Shop sales, Stock Batches): each one's open
 *   amount at the start (helpers below).
 * - For running balances that have no reliable event date (Cash & Bank
 *   transactions, Owner Ledger rows, Salary Advances): the balance now less
 *   what the books have already recorded since the start, so the two agree
 *   from the first day.
 */
import { emptyCharges, sumCharges, type ChargeAmounts } from "./charge-heads";
import type { SystemAccountKey } from "./chart-of-accounts";
import { JournalRuleError, roundMoney, toCents } from "./journal-rules";
import type { JournalLineInput } from "./posting-plans";

export type OpeningSide = "DEBIT" | "CREDIT";

/** One record behind an Opening Balance line (an Invoice, a Cash & Bank figure, an item…). */
export type OpeningSource = {
  id: string;
  label: string;
  detail?: string | null;
  date?: Date | null;
  amount: number;
  href?: string | null;
};

export type OpeningLineDraft = {
  /** "cash:<accountId>" or a built-in account key, e.g. "RENT_RECEIVABLE". */
  key: string;
  label: string;
  group: "ASSET" | "LIABILITY";
  /** The account's normal side: a positive amount posts here, a negative one on the other side. */
  side: OpeningSide;
  ref: { accountKey: SystemAccountKey } | { cashAndBankAccountId: string };
  /** Suggested amount (normal side positive). */
  amount: number;
  /** What the amount is made of (largest first, possibly capped). */
  sources: OpeningSource[];
  /** How many sources there are in all (sources may be capped). */
  sourceCount: number;
  /** How the line was worked out, and anything to check. */
  notes: string[];
};

export type PlannedOpeningLine = OpeningLineDraft & {
  suggested: number;
  amount: number;
  edited: boolean;
};

export type OpeningPlan = {
  lines: PlannedOpeningLine[];
  totals: { debit: number; credit: number };
  /** The balancing line on Opening Balances equity (null when assets = liabilities). */
  equity: { side: OpeningSide; amount: number } | null;
  /** The opening Journal Entry's lines (empty when every amount is zero). */
  journalLines: JournalLineInput[];
};

const opposite = (side: OpeningSide): OpeningSide => (side === "DEBIT" ? "CREDIT" : "DEBIT");

/**
 * Turn the pre-filled lines and the admin's edits (key → amount) into the
 * opening entry: every line on its account's side (a negative amount on the
 * other side), and the difference to Opening Balances equity so it balances.
 */
export function planOpeningBalances(
  drafts: OpeningLineDraft[],
  edits: Record<string, unknown> = {},
): OpeningPlan {
  const known = new Set(drafts.map((d) => d.key));
  for (const key of Object.keys(edits)) {
    if (!known.has(key)) throw new JournalRuleError(`Unknown Opening Balance line “${key}”`);
  }

  let debitCents = 0;
  let creditCents = 0;
  const journalLines: JournalLineInput[] = [];
  const lines: PlannedOpeningLine[] = drafts.map((draft) => {
    const suggested = roundMoney(draft.amount);
    let amount = suggested;
    let edited = false;
    if (edits[draft.key] !== undefined && edits[draft.key] !== null && edits[draft.key] !== "") {
      const value = typeof edits[draft.key] === "number" ? (edits[draft.key] as number) : Number(edits[draft.key]);
      if (!Number.isFinite(value)) {
        throw new JournalRuleError(`The amount for “${draft.label}” must be a number`);
      }
      if (roundMoney(value) !== value) {
        throw new JournalRuleError(`The amount for “${draft.label}” must be a number with at most two decimals`);
      }
      amount = roundMoney(value);
      edited = toCents(amount) !== toCents(suggested);
    }
    const cents = toCents(amount);
    if (cents !== 0) {
      const side = cents > 0 ? draft.side : opposite(draft.side);
      const abs = Math.abs(cents);
      if (side === "DEBIT") debitCents += abs;
      else creditCents += abs;
      journalLines.push({
        ...draft.ref,
        [side === "DEBIT" ? "debit" : "credit"]: abs / 100,
        memo: draft.label,
      });
    }
    return { ...draft, suggested, amount, edited };
  });

  const diff = debitCents - creditCents;
  const equity: OpeningPlan["equity"] =
    diff === 0 ? null : { side: diff > 0 ? "CREDIT" : "DEBIT", amount: Math.abs(diff) / 100 };
  if (equity) {
    journalLines.push({
      accountKey: "OPENING_BALANCES",
      [equity.side === "DEBIT" ? "debit" : "credit"]: equity.amount,
      memo: "Difference to Opening Balances",
    });
  }
  return {
    lines,
    totals: { debit: debitCents / 100, credit: creditCents / 100 },
    equity,
    journalLines: journalLines.length >= 2 ? journalLines : [],
  };
}

// ------------------------------------------------- open amounts at the start

const before = (date: Date, start: Date) => date.getTime() < start.getTime();

/** A document's total less what was paid on it before the start (never below zero). */
export function documentOpenAtStart(
  total: number,
  payments: { amount: number; paidAt: Date }[],
  start: Date,
): number {
  const paid = payments.filter((p) => before(p.paidAt, start)).reduce((s, p) => s + toCents(p.amount), 0);
  return Math.max(0, toCents(total) - paid) / 100;
}

/** A Payment on the Invoice, split across its charges as pm records it (`RentPaymentForBooks.charges`). */
export type InvoicePaymentAtStart = { paidAt: Date; charges: ChargeAmounts };

/**
 * What a Tenant still owed on an Invoice at the start, charge by charge: each
 * Payment before the start split across the charges the way the Invoice
 * records it (stored split, or rent first for legacy Payments; pm works the
 * split out in paid order and hands it over through the subledger port).
 */
export function invoiceOpenAtStart(input: {
  charges: ChargeAmounts;
  payments: InvoicePaymentAtStart[];
  start: Date;
}): { total: number; byCharge: ChargeAmounts } {
  const prior = input.payments
    .filter((p) => before(p.paidAt, input.start))
    .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
  let paid = emptyCharges();
  for (const p of prior) paid = sumCharges(paid, p.charges);
  // As recorded: a split that paid a charge more than it billed is not corrected
  // here — it is reported (overpaidCharges) and fixed on the Payment.
  const byCharge = emptyCharges();
  let cents = 0;
  for (const k of Object.keys(byCharge) as (keyof ChargeAmounts)[]) {
    const open = Math.max(0, toCents(input.charges[k]) - toCents(paid[k]));
    byCharge[k] = open / 100;
    cents += open;
  }
  return { total: cents / 100, byCharge };
}

/**
 * A Security Deposit still held at the start: as invoiced (paid or not — the
 * unpaid part sits in Tenant Receivable), less what was applied to rent,
 * deducted or refunded before the start.
 */
export function depositHeldAtStart(input: {
  invoiced: number;
  appliedToRent: number;
  deducted: number;
  refunded: number;
}): number {
  const cents =
    toCents(input.invoiced) - toCents(input.appliedToRent) - toCents(input.deducted) - toCents(input.refunded);
  return Math.max(0, cents) / 100;
}

/** Balance now less what the books have recorded since the start. */
export function balanceAtStartFromNow(balanceNow: number, recordedSinceStart: number): number {
  return (toCents(balanceNow) - toCents(recordedSinceStart)) / 100;
}

/** Stock still in a batch at the start × its cost, in cents (the way the Stock valuation counts it). */
export function batchValueAtStart(input: {
  quantityReceived: number;
  drawnBeforeStart: number;
  costPerUnit: number;
}): number {
  const left = Math.max(0, input.quantityReceived - input.drawnBeforeStart);
  return Math.round(left * input.costPerUnit * 100) / 100;
}

/** Sort sources largest first and cap them, keeping the full count. */
export function capSources(sources: OpeningSource[], cap = 300): { sources: OpeningSource[]; sourceCount: number } {
  const nonZero = sources.filter((s) => toCents(s.amount) !== 0);
  const sorted = [...nonZero].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  return { sources: sorted.slice(0, cap), sourceCount: nonZero.length };
}
