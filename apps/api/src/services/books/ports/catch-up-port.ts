import type { Prisma } from "@prisma/client";
import type { JournalSource } from "../books.service";
import type { JournalLineInput } from "../posting-plans";

/**
 * The catch-up port (P2-1, ADR-009, ADR-041(h)): how a module tells the books
 * which of its records are waiting for a Journal Entry, without the books
 * reading the module's records itself.
 *
 * The books own the kinds, the labels and the pending list. A module registers
 * one provider per block of kinds; the provider lists its records dated on or
 * after the Books Start Date with their planned lines. The books drop the ones
 * that already have an entry, order them (Invoices first, then by date, then
 * by the provider's `sequence`, then as listed) and post each in its own
 * transaction, exactly as before the inversion.
 *
 * A kind that no provider lists, and that the books no longer scan inline, is
 * an error: the catch-up refuses to run rather than silently miss a record.
 */

type Db = Prisma.TransactionClient;
/** How the books run one posting transaction (the caller's `withCashAndBankTransaction`, or a test's). */
export type CatchUpRun = <T>(work: (tx: Db) => Promise<T>) => Promise<T>;

export const CATCH_UP_KINDS = [
  "INVOICE",
  "PAYMENT",
  "EXPENSE",
  "TRANSFER",
  "CASH_AND_BANK_OPENING",
  "OWNER_TOP_UP",
  "OWNER_PAYOUT",
  "OWNER_INVOICE",
  "OWNER_INVOICE_PAYMENT",
  "BULK_UTILITY_BILL",
  "BULK_UTILITY_BILL_PAYMENT",
  "SUPPLIER_BILL",
  "SUPPLIER_PAYMENT",
  "PAYROLL_LINE",
  "SALARY_ADVANCE",
  "STOCK",
  "SHOP",
  /*
   * THE FIVE PATHS WITH NO KIND (the owner, 18 November 2026, 03:10: "Five paths declare a catch-up
   * kind or refuse"). Each of them writes money that nothing would ever post for a Company that has
   * not set its Books Start Date. They are listed here, at the end, so that the kinds above - which
   * are the ones that existed before the measurement - are not read as part of the five.
   *
   * Built: the Security Deposit refund, a cancelled salary advance (with the payment out it used to
   * take with it), the kept part of a partly refunded Payment, the move-out settlement, and an
   * advance recovered through payroll. ALL FIVE ARE BUILT.
   *
   * The fifth needed the recovery recorded against each advance first - not because nothing recorded
   * it (the Payslip carried the day, a figure and the line; that claim was withdrawn under review)
   * but because the payslip's figure is the PLANNED deduction, not what was actually recovered.
   * Advances recovered before those fields existed are named rather than posted, because which line
   * recovered which advance cannot be told apart once an employee has several payslips carrying a
   * deduction.
   *
   * This list is the place that goes stale, so it is checked when a kind is added: it said "still to
   * come: a cancelled salary advance" in the commit that added the cancelled salary advance.
   */
  "SECURITY_DEPOSIT_REFUND",
  "SALARY_ADVANCE_CANCEL",
  "PAYMENT_REFUND_KEPT",
  "DEPOSIT_SETTLEMENT",
  "ADVANCE_RECOVERY",
] as const;
export type CatchUpKind = (typeof CATCH_UP_KINDS)[number];

export const CATCH_UP_LABELS: Record<CatchUpKind, string> = {
  INVOICE: "Invoices",
  PAYMENT: "Payments",
  EXPENSE: "Expenses",
  TRANSFER: "Transfers",
  CASH_AND_BANK_OPENING: "Cash & Bank Opening Balances",
  OWNER_TOP_UP: "Owner Top-ups",
  OWNER_PAYOUT: "Owner Payouts",
  OWNER_INVOICE: "Owner Invoices",
  OWNER_INVOICE_PAYMENT: "Owner Invoice Payments",
  BULK_UTILITY_BILL: "Supplier utility bills",
  BULK_UTILITY_BILL_PAYMENT: "Supplier utility bill payments",
  SUPPLIER_BILL: "Supplier Bills",
  SUPPLIER_PAYMENT: "Supplier payments",
  PAYROLL_LINE: "Salary payments",
  SALARY_ADVANCE: "Salary advances",
  SECURITY_DEPOSIT_REFUND: "Security Deposit refunds",
  SALARY_ADVANCE_CANCEL: "Salary advances cancelled",
  PAYMENT_REFUND_KEPT: "Kept from partly refunded Payments",
  DEPOSIT_SETTLEMENT: "Security Deposit deductions at move-out",
  ADVANCE_RECOVERY: "Salary advances recovered in payroll",
  STOCK: "Stock movements",
  SHOP: "Shop sales and payments",
};

/**
 * Where each block of records sat in the catch-up scan before the inversion.
 * Records with the same date post in this order, so the pending list is the
 * one the books produced when they scanned every module themselves. A module
 * registers its provider with the value of its block.
 */
export const CATCH_UP_SEQUENCE = {
  /**
   * The pm provider's sequence. Before the inversion the books scanned the pm
   * documents and their own Transfers and Cash & Bank openings as one run of
   * blocks; each block keeps its place below, and the pm provider marks each
   * candidate with its block (`CatchUpCandidate.sequence`).
   */
  PM_DOCUMENTS: 10,
  /** Invoices. */
  INVOICES: 10,
  /** Payments. */
  PAYMENTS: 11,
  /** Expenses. */
  EXPENSES: 12,
  /** Transfers between Cash & Bank Accounts (a books record, scanned by the books). */
  TRANSFERS: 13,
  /** Cash & Bank Opening Balances (a books record, scanned by the books). */
  CASH_AND_BANK_OPENINGS: 14,
  /** Owner Top-ups and Payouts. */
  OWNER_MONEY: 15,
  /** Owner Invoices. */
  OWNER_INVOICES: 16,
  /** Owner Invoice Payments. */
  OWNER_INVOICE_PAYMENTS: 17,
  /**
    * Security Deposit refunds and move-out settlements, after the Payments that took the deposit in.
    * The settlement is listed before the refund inside the block, which is the order the live path
    * posts them in.
    *
    * This comment has now been wrong in both directions, caught by two consecutive reviews: it
    * claimed the settlement before it was a kind, and then denied it after it became one. It is
    * checked when a kind is added to this block.
    */
  SECURITY_DEPOSITS: 18,
  /** The next free block for a module that comes later (assoc, sales): above every value above and below 20. */
  NEXT_FREE_BELOW_UTILITY: 19,
  /** Bulk Utility Bills and their payments. */
  UTILITY_BILLS: 20,
  /** Supplier Bills and Supplier payments. */
  SUPPLIER_BILLS: 30,
  /** Salary payments and advances. */
  PAYROLL: 40,
  /** Stock batches, Supply usages, stock adjustments. */
  STOCK_MOVEMENTS: 50,
  /** Shop sales and Shop Account payments. */
  SHOP_SALES: 60,
} as const;

/** The blocks the books scan themselves; no provider may claim them (slice 5 review S5-F1). */
export const BOOKS_SEQUENCES: readonly number[] = [CATCH_UP_SEQUENCE.TRANSFERS, CATCH_UP_SEQUENCE.CASH_AND_BANK_OPENINGS];

/** One module record waiting for its Journal Entry, as the owning module describes it. */
export type CatchUpCandidate = {
  kind: CatchUpKind;
  source: JournalSource;
  date: Date;
  memo: string;
  createdById?: string | null;
  /**
   * Where this record's block sat in the scan before the inversion, when the
   * provider's kinds spanned several blocks (pm). Defaults to the provider's
   * `sequence`.
   */
  sequence?: number;
  /**
   * The lines: planned from the record now (`null` = moves no money, never
   * counted as waiting), or built inside the posting transaction when they
   * read entries posted just before.
   */
  lines: JournalLineInput[] | null | ((tx: Db) => Promise<JournalLineInput[] | null>);
};

export type CatchUpProvider = {
  /** The area (code-area-map) whose records these are. Diagnostics only. */
  area: string;
  /** The kinds this provider lists. Every kind the books no longer scan inline needs exactly one provider. */
  kinds: readonly CatchUpKind[];
  /** A `CATCH_UP_SEQUENCE` value: where these records sat in the scan before the inversion. */
  sequence: number;
  /**
   * Every `CATCH_UP_SEQUENCE` value its candidates may carry when its kinds
   * spanned several blocks (pm). Defaults to `[sequence]`. Checked against
   * every other provider's values and against the books' own, so two
   * providers can never share a block (slice 5 review S5-F1).
   */
  sequences?: readonly number[];
  /**
   * The module's records dated on or after `start` that want a Journal Entry,
   * each with its lines. The books drop the ones already settled, so listing
   * one that has an entry is harmless; listing one dated before `start` is
   * dropped too. `warn` reports things the catch-up does not post that an
   * admin should look at (shown with the pending list).
   */
  listWaiting(db: Db, companyId: string, start: Date, warn: (message: string) => void): Promise<CatchUpCandidate[]>;
  /**
   * Re-posting the module must do before the books catch up (once, or when
   * something it depends on changed; pm's Supplier-utility re-post). Each
   * entry it changes is reversed on its own date and posted again. Returns a
   * one-line summary when it did anything, for the books' log, else null.
   */
  beforeCatchUp?(db: Db, companyId: string, run?: CatchUpRun): Promise<string | null>;
};

/** The block values a provider may emit: its declared ones, else its `sequence`. */
export const providerSequences = (p: Pick<CatchUpProvider, "sequence" | "sequences">): readonly number[] => p.sequences ?? [p.sequence];

const providers = new Map<string, CatchUpProvider>();

const keyOf = (p: Pick<CatchUpProvider, "area" | "kinds">) => `${p.area}:${[...p.kinds].sort().join(",")}`;

/**
 * Register (or replace) a module's provider. Idempotent per area and kind
 * set. Every kind has exactly one owner and every `sequence` one provider:
 * a second provider for a kind would double the pending count, and two
 * providers on one sequence would interleave on equal dates.
 */
export function registerCatchUpProvider(provider: CatchUpProvider): void {
  if (!provider.kinds.length) throw new Error(`catch-up provider for ${provider.area} lists no kinds`);
  const mine = providerSequences(provider);
  if (!mine.includes(provider.sequence)) {
    throw new Error(`catch-up provider for ${provider.area} declares sequences ${mine.join(", ")} that leave out its own ${provider.sequence}`);
  }
  const booksOwned = mine.filter((s) => BOOKS_SEQUENCES.includes(s));
  if (booksOwned.length) {
    throw new Error(`catch-up provider for ${provider.area} claims sequence ${booksOwned.join(", ")}, which the books scan themselves: one provider per sequence`);
  }
  const key = keyOf(provider);
  for (const [otherKey, other] of providers) {
    if (otherKey === key) continue;
    const shared = provider.kinds.filter((k) => other.kinds.includes(k));
    if (shared.length) {
      throw new Error(`catch-up provider for ${provider.area} lists ${shared.join(", ")}, already listed by ${other.area}: one provider per kind`);
    }
    const sharedSequences = mine.filter((s) => providerSequences(other).includes(s));
    if (sharedSequences.length) {
      throw new Error(`catch-up provider for ${provider.area} reuses sequence ${sharedSequences.join(", ")} of ${other.area}: one provider per sequence`);
    }
  }
  providers.set(key, provider);
}

/** The registered providers, in `sequence` order (registration order breaks ties). */
export function catchUpProviders(): CatchUpProvider[] {
  return [...providers.values()].sort((a, b) => a.sequence - b.sequence);
}

/**
 * Refuse to scan when a kind has nobody to list it, or two owners.
 * `inlineKinds` are the kinds the books still read themselves (they shrink
 * slice by slice).
 */
export function assertCatchUpKindsCovered(inlineKinds: readonly CatchUpKind[]): void {
  const covered = new Set<CatchUpKind>(inlineKinds);
  for (const p of providers.values()) {
    for (const k of p.kinds) {
      if (covered.has(k) && inlineKinds.includes(k)) {
        throw new Error(`Books catch-up: ${k} is scanned by the books and listed by the ${p.area} provider: one owner per kind`);
      }
      covered.add(k);
    }
  }
  const missing = CATCH_UP_KINDS.filter((k) => !covered.has(k));
  if (missing.length) {
    throw new Error(
      `Books catch-up: no provider registered for ${missing.join(", ")}. ` +
        "Register the module ports (src/routes/books-module-ports.ts) before running the catch-up.",
    );
  }
}

/** Tests only: forget every provider. */
export function resetCatchUpProvidersForTests(): void {
  providers.clear();
}
