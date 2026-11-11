/**
 * Pure rules of the books (no Prisma): what makes a Journal Entry valid, when
 * the Books Start Date lets an event post, and how a Ledger Account's balance
 * reads by its kind. Used by books.service.ts.
 *
 * Money: amounts are stored as Float (the repo norm) but always rounded to
 * cents here, and balance is checked in integer cents, so 0.1 + 0.2 = 0.3.
 */
import { businessDateOf, zonedTimeToUtc } from "@/utils/business-timezone";

export type LedgerAccountKind = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";

/** A rule the user (or a posting plan) broke — shown as a 400. */
export class JournalRuleError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "JournalRuleError";
  }
}

export const toCents = (n: number) => Math.round(n * 100);
export const roundMoney = (n: number) => toCents(n) / 100;

type Amounts = { debit?: number | null; credit?: number | null };

/**
 * Validate and normalise an entry's lines: amounts rounded to cents, zero lines
 * dropped. Refuses negatives, a line with both sides, fewer than two lines,
 * no debit or no credit, and anything that does not balance.
 */
export function normalizeJournalLines<T extends Amounts>(
  lines: T[],
): { lines: (T & { debit: number; credit: number })[]; total: number } {
  const out: (T & { debit: number; credit: number })[] = [];
  for (const line of lines) {
    const debit = line.debit ?? 0;
    const credit = line.credit ?? 0;
    if (!Number.isFinite(debit) || !Number.isFinite(credit)) {
      throw new JournalRuleError("Every Journal Entry amount must be a number");
    }
    if (debit < 0 || credit < 0) {
      throw new JournalRuleError("Journal Entry amounts cannot be negative");
    }
    const d = roundMoney(debit);
    const c = roundMoney(credit);
    if (d > 0 && c > 0) {
      throw new JournalRuleError("Each line takes either a debit or a credit, not both");
    }
    if (d === 0 && c === 0) continue;
    out.push({ ...line, debit: d, credit: c });
  }
  if (out.length < 2) {
    throw new JournalRuleError("A Journal Entry needs at least two lines with an amount");
  }
  const debitCents = out.reduce((s, l) => s + toCents(l.debit), 0);
  const creditCents = out.reduce((s, l) => s + toCents(l.credit), 0);
  if (debitCents === 0 || creditCents === 0) {
    throw new JournalRuleError("A Journal Entry needs at least one debit and one credit");
  }
  if (debitCents !== creditCents) {
    throw new JournalRuleError(
      `The Journal Entry does not balance: debits ${(debitCents / 100).toFixed(2)}, credits ${(
        creditCents / 100
      ).toFixed(2)}`,
    );
  }
  return { lines: out, total: debitCents / 100 };
}

export type BooksGate =
  | { post: true }
  | { post: false; reason: "BOOKS_NOT_STARTED" | "BEFORE_BOOKS_START" };

/** Nothing posts until the Books Start Date is set, and nothing dated before it. */
export function booksGate(date: Date, booksStartDate: Date | null | undefined): BooksGate {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new JournalRuleError("A Journal Entry needs a valid date");
  }
  if (!booksStartDate) return { post: false, reason: "BOOKS_NOT_STARTED" };
  if (date.getTime() < booksStartDate.getTime()) {
    return { post: false, reason: "BEFORE_BOOKS_START" };
  }
  return { post: true };
}

/**
 * The moment the books open (Brief 15 A, R10-G3(a)). The Books Start Date is stored as a date
 * label, UTC midnight of the day; the books open at the Company's midnight on that day, in its own
 * zone (21:00Z the day before, for Mogadishu). `getBooksStartDate` returns this moment, so every
 * comparison with it ("dated before the Books Start Date") is the Company's business day, as it was
 * when the moment itself was stored.
 */
export function booksStartInstant(label: Date, timeZone: string): Date {
  return zonedTimeToUtc(label.getUTCFullYear(), label.getUTCMonth() + 1, label.getUTCDate(), 0, 0, 0, 0, timeZone);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Setting the Books Start Date ("YYYY-MM-DD"): stored as that day's date label, UTC midnight
 * (R10-G3(a), Brief 15 A; before, the zone's midnight, 21:00Z the day before in Mogadishu). Not
 * in the future: no later than the day after the Company's today, the tolerance it always had;
 * locked once any Journal Entry exists (moving it would leave posted entries on the wrong side).
 */
export function planBooksStartDate(input: {
  date: string;
  now: Date;
  hasEntries: boolean;
  timeZone: string;
}): Date {
  if (input.hasEntries) {
    throw new JournalRuleError(
      "The Books Start Date is locked: Journal Entries have already been posted",
    );
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((input.date ?? "").trim());
  if (!m) throw new JournalRuleError("Books Start Date must be a date (YYYY-MM-DD)");
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    throw new JournalRuleError("Books Start Date must be a real date");
  }
  const start = new Date(Date.UTC(y, mo - 1, d));
  if (start.getTime() > businessDateOf(input.now, input.timeZone).getTime() + DAY_MS) {
    throw new JournalRuleError("Books Start Date cannot be in the future");
  }
  return start;
}

/** The side on which a kind of Ledger Account grows. */
export function normalBalanceSide(kind: LedgerAccountKind): "DEBIT" | "CREDIT" {
  return kind === "ASSET" || kind === "EXPENSE" ? "DEBIT" : "CREDIT";
}

/** Balance shown for an account: positive on its normal side. */
export function accountBalance(
  kind: LedgerAccountKind,
  totals: { debit: number; credit: number },
): number {
  const net = toCents(totals.debit) - toCents(totals.credit);
  return (normalBalanceSide(kind) === "DEBIT" ? net : -net) / 100;
}

/** Each line with the account's balance after it (normal side positive). */
export function runningBalances<T extends { debit: number; credit: number }>(
  kind: LedgerAccountKind,
  lines: T[],
  opening = 0,
): (T & { runningBalance: number })[] {
  const sign = normalBalanceSide(kind) === "DEBIT" ? 1 : -1;
  let cents = toCents(opening);
  return lines.map((line) => {
    cents += sign * (toCents(line.debit) - toCents(line.credit));
    return { ...line, runningBalance: cents / 100 };
  });
}

/** The lines that exactly undo `lines`. */
export function reverseLines<T extends { debit: number; credit: number }>(lines: T[]): T[] {
  return lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
}

type ComparableLine = {
  ledgerAccountId: string;
  debit: number;
  credit: number;
  buildingId?: string | null;
  unitId?: string | null;
  ownerId?: string | null;
  supplierId?: string | null;
};

const lineKey = (l: ComparableLine) =>
  [l.ledgerAccountId, toCents(l.debit), toCents(l.credit), l.buildingId ?? "", l.unitId ?? "", l.ownerId ?? "", l.supplierId ?? ""].join(
    "|",
  );

/** Same accounts, amounts and dimensions (order ignored). */
export function sameLines(a: ComparableLine[], b: ComparableLine[]): boolean {
  if (a.length !== b.length) return false;
  const left = a.map(lineKey).sort();
  const right = b.map(lineKey).sort();
  return left.every((k, i) => k === right[i]);
}
