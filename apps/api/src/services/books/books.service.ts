import { throwIfTransactionIsLost } from "@/lib/lost-insert";
import { randomUUID } from "crypto";
import type { JournalEntry, JournalLine, Prisma } from "@prisma/client";
import {
  builtInAccount,
  cashAndBankLedgerSeed,
  CHART_OF_ACCOUNTS_VERSION,
  ledgerAccountUniqueKey,
  matchBuiltInExpenseAccount,
  nextAccountCode,
  OFFERED_EXPENSE_CATEGORY_KEYS,
  planChartRenames,
  planChartSeed,
  type LedgerAccountSeed,
  type SystemAccountKey,
} from "./chart-of-accounts";
import {
  booksGate,
  booksStartInstant,
  JournalRuleError,
  normalizeJournalLines,
  reverseLines,
  sameLines,
  toCents,
} from "./journal-rules";
import type { JournalLineInput, JournalSourceType } from "./posting-plans";
import { businessDayKey } from "@/utils/business-timezone";
import { nullOrUnsetArms } from "@/utils/mongo-filters";
import { usePostgres } from "@/lib/db-provider";
import { companyTimeZone } from "@/areas/platform/company-time-zone";

/**
 * The books engine: the only writer of Journal Entries.
 *
 *   await withCashAndBankTransaction(async (tx) => {
 *     const expense = await tx.expense.create(...);            // business record
 *     await postCashAndBank(tx, ...);                           // money
 *     await postJournalEntry(tx, {                              // books
 *       companyId, date: expense.expenseDate,
 *       source: { type: JOURNAL_SOURCE.EXPENSE, id: expense.id },
 *       memo: `Expense: ${expense.title}`,
 *       lines: planExpenseJournal(...),
 *     });
 *   });
 *
 * - Every entry balances (validated in cents) and has ≥ 2 lines.
 * - Nothing posts until the Company's Books Start Date is set, nor anything
 *   dated before it (the call returns SKIPPED; pass `strict` to throw instead).
 * - One active entry per source (sourceType + sourceId), enforced by the unique
 *   `postingKey`: posting the same event twice returns the existing entry.
 * - Entries are never deleted: `reverseJournalEntry` writes the opposite entry
 *   and frees the source, so a corrected version can be posted.
 *   `syncJournalEntry` does reverse + re-post only when the lines changed.
 */

type Db = Prisma.TransactionClient;

/**
 * The Company's own Book (brief 8 contract A7, ADR-009: "Books (the Company's own, plus one per
 * Association)"). Rows of the Company's Book carry no `bookRef` (never written, or null); an association's rows carry
 * "assoc:<associationId>". Company-level reads filter with this, so association money never
 * reaches the Company's trial balance, chart, journal list or Manual Journals.
 */
// Prisma on MongoDB: `bookRef: null` does not match a field never written, and `isSet: false` does
// not match an explicit null, so both are listed. Never spread this into a `where` that has its own OR.
// On PostgreSQL there is no `isSet`; utils/mongo-filters.ts gives the measured arm for it.
export const COMPANY_BOOK = { OR: nullOrUnsetArms("bookRef", ["Account", "LedgerAccount", "JournalEntry", "JournalLine"]) } satisfies {
  OR: Prisma.LedgerAccountWhereInput[] & Prisma.JournalLineWhereInput[] & Prisma.JournalEntryWhereInput[] & Prisma.AccountWhereInput[];
};

export type JournalSource = { type: JournalSourceType; id?: string | null };

export type PostJournalEntryInput = {
  companyId: string;
  date: Date;
  source: JournalSource;
  memo: string;
  lines: JournalLineInput[];
  createdById?: string | null;
  /**
   * The Book the entry is in (contract §5 A7, opaque): an association's Book.
   * Omitted for the Company's own Book; the field is then not written at all.
   */
  bookRef?: string | null;
};

export type SkipReason = "BOOKS_NOT_STARTED" | "BEFORE_BOOKS_START" | "NOTHING_TO_POST";

export type PostJournalResult =
  | { status: "POSTED"; entry: JournalEntry; lines: JournalLine[] }
  | { status: "EXISTS"; entry: JournalEntry }
  | { status: "SKIPPED"; reason: SkipReason };

export type ReverseJournalResult =
  | { status: "REVERSED"; reversal: JournalEntry; original: JournalEntry }
  | { status: "NOTHING_TO_REVERSE" };

export type SyncJournalResult =
  | PostJournalResult
  | { status: "UNCHANGED"; entry: JournalEntry }
  | { status: "REVERSED_ONLY"; reversal: JournalEntry };

const SKIP_MESSAGES: Record<Exclude<SkipReason, "NOTHING_TO_POST">, string> = {
  BOOKS_NOT_STARTED: "Set the Books Start Date before posting Journal Entries",
  BEFORE_BOOKS_START: "The date is before the Books Start Date",
};

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

/** The `postingKey` an event's active Journal Entry holds. */
export function activePostingKey(companyId: string, source: JournalSource): string {
  if (!source.id) throw new Error("activePostingKey needs a source id");
  return `${companyId}:${source.type}:${source.id}`;
}

// ---------------------------------------------------------------- settings

export async function getBooksSettings(db: Db, companyId: string) {
  return db.booksSettings.findFirst({ where: { companyId } });
}

/**
 * The moment the Company's books open, or null before the Books Start Date is set. Brief 15 A
 * (R10-G3(a)): the stored date is a label (UTC midnight of the day) and this returns the Company's
 * midnight on that day in its own zone (journal-rules `booksStartInstant`), so every "dated before
 * the Books Start Date" comparison keeps its meaning. The stored label itself is
 * `getBooksSettings(...).booksStartDate`. A start stored by earlier code at the zone's midnight is
 * re-labelled once by scripts/b15-relabel-books-start.ts (R10-G4(a)); no reader guesses its frame:
 * a stored value that is not a UTC midnight is refused (ledger review F2), so the books can never
 * open a day early.
 */
export async function getBooksStartDate(db: Db, companyId: string): Promise<Date | null> {
  const label = (await getBooksSettings(db, companyId))?.booksStartDate ?? null;
  if (!label) return null;
  if (label.getUTCHours() || label.getUTCMinutes() || label.getUTCSeconds() || label.getUTCMilliseconds()) {
    throw new JournalRuleError(
      `The Books Start Date is stored in an older form (${label.toISOString()}) and must be converted once before the books can be used. Contact support.`,
    );
  }
  return booksStartInstant(label, await companyTimeZone(db, companyId));
}

/**
 * "YYYY-MM-DD" of a date in the Company's zone (Brief 15 A: the zone is the Company's own, never
 * the server-wide BUSINESS_TZ, which is retired). Callers read the zone once with
 * `companyTimeZone(db, companyId)`.
 */
export function businessDay(date: Date, timeZone: string): string {
  return businessDayKey(date, timeZone);
}

/**
 * The Lock (R10-R9(a)): true once the Company has a Journal Entry in any book (its own or an
 * association's), reversed ones included. Platform's time zone guard gets this as a port.
 */
export async function companyHasJournalEntries(db: unknown, companyId: string): Promise<boolean> {
  const entry = await (db as Db).journalEntry.findFirst({ where: { companyId }, select: { id: true } });
  return !!entry;
}

/**
 * Refuse recording or changing money dated before the Books Start Date: that
 * period is summed into the Opening Balances, so a change there would move
 * Cash & Bank without a Journal Entry. No-op until the date is set.
 */
export async function assertBooksOpenFor(
  db: Db,
  companyId: string,
  date: Date,
  what: string,
  /**
   * What the person can do about it, when the caller knows (the owner, 18 November 2026, 03:10:
   * "A refusal may only name an action that exists"). Left out, the message only says no - which
   * is weak, but it is not a lie; a hint naming a route that does not exist would be.
   */
  hint?: string,
): Promise<void> {
  const start = await getBooksStartDate(db, companyId);
  if (start && date.getTime() < start.getTime()) {
    throw new JournalRuleError(
      `${what} is dated before the Books Start Date (${businessDay(start, await companyTimeZone(db, companyId))}). Money before that date is part of the Opening Balances and cannot be recorded or changed.${hint ? ` ${hint}` : ""}`,
    );
  }
}

/** The Company's BooksSettings row, created if missing. */
export async function ensureBooksSettings(db: Db, companyId: string) {
  const existing = await getBooksSettings(db, companyId);
  if (existing) return existing;
  try {
    return await db.booksSettings.create({
      data: { companyId, chartVersion: 0, lastManualJournalNumber: 0 },
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    throwIfTransactionIsLost(db, err, "companyId");
    return db.booksSettings.findFirstOrThrow({ where: { companyId } });
  }
}

// ---------------------------------------------------------- chart seeding

/** Create one Ledger Account by its unique key (or return the one a concurrent request just made). */
export async function createLedgerAccount(db: Db, companyId: string, seed: LedgerAccountSeed) {
  try {
    return await db.ledgerAccount.create({
      data: {
        companyId,
        kind: seed.kind,
        name: seed.name,
        code: seed.code,
        systemKey: seed.systemKey,
        cashAndBankAccountId: seed.cashAndBankAccountId,
        isBuiltIn: seed.isBuiltIn,
        isActive: true,
        uniqueKey: seed.uniqueKey,
        ...(seed.bookRef ? { bookRef: seed.bookRef } : {}),
      },
    });
  } catch (err) {
    // Seeded at the same moment by another request: use theirs.
    if (!isUniqueViolation(err)) throw err;
    throwIfTransactionIsLost(db, err, "uniqueKey");
    return db.ledgerAccount.findFirstOrThrow({ where: { uniqueKey: seed.uniqueKey } });
  }
}

/**
 * Give a Company the default Chart of Accounts, a Ledger Account per Cash &
 * Bank Account, and link every Expense Category to an expense Ledger Account.
 * Idempotent and cheap once done; runs lazily on the accounting pages, the
 * Expense Category list and when the Books Start Date is set.
 */
export async function ensureChartOfAccounts(db: Db, companyId: string): Promise<void> {
  const settings = await ensureBooksSettings(db, companyId);
  const [ledgerAccounts, cashAccounts] = await Promise.all([
    db.ledgerAccount.findMany({ where: { companyId, ...COMPANY_BOOK }, select: { id: true, uniqueKey: true, systemKey: true, name: true } }),
    db.account.findMany({ where: { companyId, isDeleted: false, ...COMPANY_BOOK }, select: { id: true } }),
  ]);
  const plan = planChartSeed(companyId, {
    existing: ledgerAccounts.map((a) => a.uniqueKey),
    cashAndBankAccountIds: cashAccounts.map((a) => a.id),
  });
  for (const seed of plan) await createLedgerAccount(db, companyId, seed);
  if (settings.chartVersion < CHART_OF_ACCOUNTS_VERSION) {
    for (const rename of planChartRenames(settings.chartVersion, ledgerAccounts)) {
      // Brief 16 ledger review F1: rename only while the account still carries the name this plan read,
      // so a Company's own rename landing between the read and this write is kept.
      const readName = ledgerAccounts.find((a) => a.id === rename.id)?.name;
      await db.ledgerAccount.updateMany({ where: { id: rename.id, name: readName }, data: { name: rename.name } });
    }
    await db.booksSettings.update({
      where: { id: settings.id },
      data: { chartVersion: CHART_OF_ACCOUNTS_VERSION },
    });
  }
  await ensureExpenseCategoriesLinked(db, companyId);
}

/** The built-in Ledger Account for `key` (created if missing). */
export async function ensureSystemLedgerAccount(db: Db, companyId: string, key: SystemAccountKey) {
  const found = await db.ledgerAccount.findFirst({ where: { companyId, systemKey: key } });
  if (found) return found;
  const builtIn = builtInAccount(key);
  if (!builtIn) throw new Error(`Unknown built-in Ledger Account ${key}`);
  return createLedgerAccount(db, companyId, {
    uniqueKey: ledgerAccountUniqueKey(companyId, { systemKey: key }),
    kind: builtIn.kind,
    name: builtIn.name,
    code: builtIn.code,
    systemKey: key,
    cashAndBankAccountId: null,
    isBuiltIn: true,
  });
}

/** The Ledger Account of a Cash & Bank Account (created if missing). */
export async function ensureCashAndBankLedgerAccount(db: Db, companyId: string, accountId: string) {
  const found = await db.ledgerAccount.findFirst({
    where: { companyId, cashAndBankAccountId: accountId },
  });
  if (found) return found;
  const account = await db.account.findFirst({ where: { id: accountId, companyId } });
  if (!account) throw new JournalRuleError("Cash & Bank Account not found");
  return createLedgerAccount(db, companyId, cashAndBankLedgerSeed(companyId, accountId));
}

/**
 * Link one Expense Category to an expense Ledger Account: a built-in one when
 * its name means one (Repairs → Repairs & Maintenance), else its own
 * Company-added expense account named after it.
 */
export async function linkExpenseCategory(
  db: Db,
  companyId: string,
  category: { id: string; name: string; ledgerAccountId?: string | null },
): Promise<string> {
  if (category.ledgerAccountId) return category.ledgerAccountId;
  const builtInKey = matchBuiltInExpenseAccount(category.name);
  let ledgerAccountId: string;
  if (builtInKey) {
    ledgerAccountId = (await ensureSystemLedgerAccount(db, companyId, builtInKey)).id;
  } else {
    const codes = await db.ledgerAccount.findMany({
      where: { companyId, kind: "EXPENSE" },
      select: { code: true },
    });
    ledgerAccountId = (
      await createLedgerAccount(db, companyId, {
        uniqueKey: ledgerAccountUniqueKey(companyId, { customId: `category-${category.id}` }),
        kind: "EXPENSE",
        name: category.name,
        code: nextAccountCode("EXPENSE", codes.map((c) => c.code)),
        systemKey: null,
        cashAndBankAccountId: null,
        isBuiltIn: false,
      })
    ).id;
  }
  await db.expenseCategory.update({ where: { id: category.id }, data: { ledgerAccountId } });
  return ledgerAccountId;
}

// Null or never written. On PostgreSQL there is no `isSet`; ExpenseCategory.ledgerAccountId is measured
// (M2 ticket 59, docs/docs/findings/M2-inline-isset-1202/measure-clean/09-isset-measure.json).
const UNLINKED = { OR: nullOrUnsetArms("ledgerAccountId", "ExpenseCategory") } satisfies { OR: Prisma.ExpenseCategoryWhereInput[] };

/**
 * Every Expense Category points at an expense Ledger Account, and the built-in
 * expense accounts offered as categories (Repairs & Maintenance, Office, Other
 * Expenses) have one. Idempotent.
 */
export async function ensureExpenseCategoriesLinked(db: Db, companyId: string): Promise<void> {
  const unlinked = await db.expenseCategory.findMany({
    where: { companyId, ...UNLINKED },
    select: { id: true, name: true, ledgerAccountId: true },
  });
  for (const category of unlinked) await linkExpenseCategory(db, companyId, category);

  for (const key of OFFERED_EXPENSE_CATEGORY_KEYS) {
    const account = await ensureSystemLedgerAccount(db, companyId, key);
    const linked = await db.expenseCategory.findFirst({
      where: { companyId, ledgerAccountId: account.id },
      select: { id: true },
    });
    if (linked) continue;
    const sameName = await db.expenseCategory.findFirst({
      where: { companyId, name: account.name },
      select: { id: true },
    });
    if (sameName) continue; // the name is taken by a category linked elsewhere
    try {
      await db.expenseCategory.create({
        data: { companyId, name: account.name, ledgerAccountId: account.id, isActive: true, isDeleted: false },
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
}

// --------------------------------------------------------------- posting

type ResolvedLine = {
  ledgerAccountId: string;
  debit: number;
  credit: number;
  memo?: string;
  buildingId?: string | null;
  unitId?: string | null;
  ownerId?: string | null;
  supplierId?: string | null;
  /** brief 9 AS (A1 C-6). */
  fundRef?: string | null;
};

function refOf(line: JournalLineInput): string {
  const refs = [
    line.accountKey && `key:${line.accountKey}`,
    line.cashAndBankAccountId && `cash:${line.cashAndBankAccountId}`,
    line.expenseCategoryId && `category:${line.expenseCategoryId}`,
    line.ledgerAccountId && `ledger:${line.ledgerAccountId}`,
  ].filter(Boolean) as string[];
  if (refs.length !== 1) {
    throw new Error("Each Journal Entry line needs exactly one Ledger Account reference");
  }
  return refs[0];
}

async function resolveRef(db: Db, companyId: string, ref: string): Promise<string> {
  const [kind, value] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
  switch (kind) {
    case "key":
      return (await ensureSystemLedgerAccount(db, companyId, value as SystemAccountKey)).id;
    case "cash":
      return (await ensureCashAndBankLedgerAccount(db, companyId, value)).id;
    case "category": {
      const category = await db.expenseCategory.findFirst({
        where: { id: value, companyId },
        select: { id: true, name: true, ledgerAccountId: true },
      });
      if (!category) throw new JournalRuleError("Expense Category not found");
      return linkExpenseCategory(db, companyId, category);
    }
    default: {
      const account = await db.ledgerAccount.findFirst({
        where: { id: value, companyId },
        select: { id: true },
      });
      if (!account) throw new JournalRuleError("Ledger Account not found");
      return account.id;
    }
  }
}

/** Validate (balance, ≥ 2 lines…) and resolve every line to a Ledger Account id. */
async function resolveLines(db: Db, companyId: string, lines: JournalLineInput[]) {
  const withRefs = lines.map((l) => ({ ...l, ref: refOf(l) }));
  const { lines: valid, total } = normalizeJournalLines(withRefs);
  const ids = new Map<string, string>();
  const resolved: ResolvedLine[] = [];
  for (const line of valid) {
    if (!ids.has(line.ref)) ids.set(line.ref, await resolveRef(db, companyId, line.ref));
    resolved.push({
      ledgerAccountId: ids.get(line.ref)!,
      debit: line.debit,
      credit: line.credit,
      ...(line.memo ? { memo: line.memo } : {}),
      buildingId: line.buildingId ?? null,
      unitId: line.unitId ?? null,
      ownerId: line.ownerId ?? null,
      supplierId: line.supplierId ?? null,
      fundRef: line.fundRef ?? null,
    });
  }
  return { lines: resolved, total };
}

/** The one Book every line's Ledger Account is in (null: the Company's own). An entry never mixes Books. */
async function bookOfLines(tx: Db, companyId: string, lines: { ledgerAccountId: string }[]): Promise<string | null> {
  const ids = [...new Set(lines.map((l) => l.ledgerAccountId))];
  const accounts = await tx.ledgerAccount.findMany({ where: { companyId, id: { in: ids } }, select: { id: true, bookRef: true } });
  const books = new Set(accounts.map((a) => a.bookRef ?? null));
  if (books.size > 1) throw new JournalRuleError("A Journal Entry cannot post to two Books (an association's Book and another)");
  return [...books][0] ?? null;
}

// ----- brief 9 AS (A1 C-6, re-check N-1) -----
/**
 * The Fund is a dimension on every association line, and each fund balances on its own. A Company-Book
 * line carries no fund (ADR-009: the Company's Book has none). Every line of an association entry
 * carries a Fund of its own Book (`<bookRef>:…`, the shape of `associationFundRef`): never none, never
 * free text, never another association's. The one exception is the reversal of an entry that itself
 * carried none (a row posted before brief 9): its lines are copied from the original, so a reversal
 * (`reversalOfId` set) with no Fund on any line is the reversal of such a row and still posts.
 */
function assertFundsBalance(bookRef: string | null, lines: ResolvedLine[], options: { reversalOfId?: string | null } = {}): void {
  const withFund = lines.filter((l) => !!l.fundRef);
  if (!bookRef) {
    if (withFund.length) throw new JournalRuleError("A Company-Book line cannot carry a Fund");
    return;
  }
  if (!(options.reversalOfId && withFund.length === 0)) {
    for (const l of lines) {
      if (!l.fundRef) throw new JournalRuleError("An association entry carries a Fund on every line");
      if (!l.fundRef.startsWith(`${bookRef}:`)) {
        throw new JournalRuleError(`Fund ${l.fundRef} is not a Fund of the entry's Book ${bookRef}`);
      }
    }
  }
  const net = new Map<string, number>();
  for (const l of lines) {
    const key = l.fundRef ?? "";
    net.set(key, (net.get(key) ?? 0) + toCents(l.debit) - toCents(l.credit));
  }
  for (const [fund, cents] of net) {
    if (cents !== 0) throw new JournalRuleError(`The entry does not balance within fund ${fund || "(none)"}: debits - credits = ${(cents / 100).toFixed(2)}`);
  }
}
// ----- end brief 9 AS -----

async function writeEntry(
  tx: Db,
  input: {
    companyId: string;
    date: Date;
    memo: string;
    sourceType: string;
    sourceId: string | null;
    postingKey: string;
    lines: ResolvedLine[];
    total: number;
    createdById?: string | null;
    number?: number | null;
    isManual?: boolean;
    reversalOfId?: string | null;
    reason?: string | null;
    bookRef?: string | null;
  },
): Promise<{ entry: JournalEntry; lines: JournalLine[] }> {
  const bookRef = await bookOfLines(tx, input.companyId, input.lines);
  // ----- brief 9 AS (A1 C-5, A2 E-8) -----
  // The entry's Book is its lines' Book. A caller that names a Book (an association's, or null for
  // the Company's) must name that one: never an entry header in one Book and its amounts in another.
  if (input.bookRef !== undefined && (input.bookRef ?? null) !== bookRef) {
    throw new JournalRuleError("The entry's Book does not match its lines' Book");
  }
  assertFundsBalance(bookRef, input.lines, { reversalOfId: input.reversalOfId });
  // ----- end brief 9 AS -----
  const book = bookRef ? { bookRef } : {};
  const entry = await tx.journalEntry.create({
    data: {
      ...book,
      companyId: input.companyId,
      date: input.date,
      memo: input.memo,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      postingKey: input.postingKey,
      number: input.number ?? null,
      isManual: input.isManual ?? false,
      totalAmount: input.total,
      reversalOfId: input.reversalOfId ?? null,
      reason: input.reason ?? null,
      createdById: input.createdById ?? null,
    },
  }).catch((err: unknown) => {
    // #227: the same source posted, or the same entry reversed, by another request at the same moment. The retry
    // runner starts again and finds that entry; its answer and the newer lines then follow from a fresh read.
    throwIfTransactionIsLost(tx, err, "postingKey");
    throw err;
  });
  await tx.journalLine.createMany({
    data: input.lines.map((l, position) => ({
      ...book,
      companyId: input.companyId,
      journalEntryId: entry.id,
      ledgerAccountId: l.ledgerAccountId,
      debit: l.debit,
      credit: l.credit,
      date: input.date,
      position,
      memo: l.memo ?? null,
      buildingId: l.buildingId ?? null,
      unitId: l.unitId ?? null,
      ownerId: l.ownerId ?? null,
      supplierId: l.supplierId ?? null,
      // brief 9 AS (A1 C-6): written only when set; a Company-Book line never carries it.
      ...(l.fundRef ? { fundRef: l.fundRef } : {}),
    })),
  });
  const lines = await tx.journalLine.findMany({
    where: { journalEntryId: entry.id },
    orderBy: { position: "asc" },
  });
  return { entry, lines };
}

/**
 * Post one event's Journal Entry inside the caller's transaction.
 * Returns SKIPPED (or throws with `strict`) before the Books Start Date, and
 * EXISTS when this source already has its active entry (idempotent).
 */
export async function postJournalEntry(
  tx: Db,
  input: PostJournalEntryInput,
  options: { strict?: boolean; number?: number; isManual?: boolean } = {},
): Promise<PostJournalResult> {
  const gate = booksGate(input.date, await getBooksStartDate(tx, input.companyId));
  if (!gate.post) {
    if (options.strict) throw new JournalRuleError(SKIP_MESSAGES[gate.reason]);
    return { status: "SKIPPED", reason: gate.reason };
  }
  if (input.lines.length === 0) {
    if (options.strict) throw new JournalRuleError("Nothing to post");
    return { status: "SKIPPED", reason: "NOTHING_TO_POST" };
  }

  const sourceId = input.source.id ?? null;
  const postingKey = sourceId
    ? activePostingKey(input.companyId, input.source)
    : `${input.companyId}:${input.source.type}:${randomUUID()}`;
  if (sourceId) {
    const existing = await tx.journalEntry.findFirst({ where: { postingKey } });
    if (existing) return { status: "EXISTS", entry: existing };
  }

  const { lines, total } = await resolveLines(tx, input.companyId, input.lines);
  const written = await writeEntry(tx, {
    companyId: input.companyId,
    date: input.date,
    memo: input.memo,
    sourceType: input.source.type,
    sourceId,
    postingKey,
    lines,
    total,
    createdById: input.createdById,
    number: options.number,
    isManual: options.isManual,
    bookRef: input.bookRef,
  });
  return { status: "POSTED", ...written };
}

/** The source's active (not reversed) Journal Entry, if any. */
export async function findActiveJournalEntry(tx: Db, companyId: string, source: JournalSource) {
  if (!source.id) return null;
  return tx.journalEntry.findFirst({ where: { postingKey: activePostingKey(companyId, source) } });
}

async function reverseEntry(
  tx: Db,
  original: JournalEntry,
  options: { date?: Date; reason?: string | null; createdById?: string | null; now?: Date },
): Promise<{ reversal: JournalEntry; original: JournalEntry }> {
  if (original.reversedAt || original.reversalOfId) {
    throw new JournalRuleError("This Journal Entry is already reversed");
  }
  const originalLines = await tx.journalLine.findMany({
    where: { journalEntryId: original.id },
    orderBy: { position: "asc" },
  });
  const requested = options.date ?? options.now ?? new Date();
  const date = requested.getTime() < original.date.getTime() ? original.date : requested;
  const { entry: reversal } = await writeEntry(tx, {
    companyId: original.companyId,
    date,
    memo: `Reversal: ${original.memo}`,
    sourceType: original.sourceType,
    sourceId: original.sourceId,
    postingKey: `${original.postingKey}:reversal:${original.id}`,
    lines: reverseLines(
      originalLines.map((l) => ({
        ledgerAccountId: l.ledgerAccountId,
        debit: l.debit,
        credit: l.credit,
        memo: l.memo ?? undefined,
        buildingId: l.buildingId,
        unitId: l.unitId,
        ownerId: l.ownerId,
        supplierId: l.supplierId,
        fundRef: l.fundRef ?? null, // brief 9 AS (A1 C-6): a reversal stays in its lines' Fund
      })),
    ),
    total: original.totalAmount,
    createdById: options.createdById,
    reversalOfId: original.id,
    reason: options.reason ?? null,
  });
  const updated = await tx.journalEntry.update({
    where: { id: original.id },
    data: {
      postingKey: `${original.postingKey}:reversed:${original.id}`,
      reversedById: reversal.id,
      reversedAt: options.now ?? new Date(),
      reason: options.reason ?? original.reason ?? null,
    },
  });
  return { reversal, original: updated };
}

/**
 * Reverse a source's active Journal Entry (a Reversal: the opposite entry, the
 * original kept and marked reversed). NOTHING_TO_REVERSE when it never posted
 * (e.g. dated before the Books Start Date). Dated `date` (default now), never
 * before the original.
 */
export async function reverseJournalEntry(
  tx: Db,
  input: {
    companyId: string;
    source: JournalSource;
    date?: Date;
    reason?: string | null;
    createdById?: string | null;
    now?: Date;
  },
): Promise<ReverseJournalResult> {
  const active = await findActiveJournalEntry(tx, input.companyId, input.source);
  if (!active) return { status: "NOTHING_TO_REVERSE" };
  return { status: "REVERSED", ...(await reverseEntry(tx, active, input)) };
}

/** Reverse one Journal Entry by id (Manual Journals). */
export async function reverseJournalEntryById(
  tx: Db,
  input: { companyId: string; entryId: string; date?: Date; reason?: string | null; createdById?: string | null },
): Promise<{ reversal: JournalEntry; original: JournalEntry }> {
  const entry = await tx.journalEntry.findFirst({ where: { id: input.entryId, companyId: input.companyId } });
  if (!entry) throw new JournalRuleError("Journal Entry not found");
  return reverseEntry(tx, entry, input);
}

/**
 * Make a source's books match its current state (for edits): unchanged lines
 * and date → nothing; changed → reverse the active entry and post the new one;
 * `lines: null` (event removed or now moves no money) → reverse only.
 */
export async function syncJournalEntry(
  tx: Db,
  input: Omit<PostJournalEntryInput, "lines"> & {
    lines: JournalLineInput[] | null;
    now?: Date;
    /** Re-posting history (not an edit): date the Reversal the same day as the original, so every past balance stays exact. */
    reverseOnOwnDate?: boolean;
    reason?: string | null;
  },
): Promise<SyncJournalResult> {
  const active = await findActiveJournalEntry(tx, input.companyId, input.source);
  const reverseActive = async () =>
    active
      ? (
          await reverseEntry(tx, active, {
            createdById: input.createdById,
            now: input.now,
            ...(input.reverseOnOwnDate ? { date: active.date } : {}),
            ...(input.reason ? { reason: input.reason } : {}),
          })
        ).reversal
      : null;

  if (!input.lines || input.lines.length === 0) {
    const reversal = await reverseActive();
    return reversal ? { status: "REVERSED_ONLY", reversal } : { status: "SKIPPED", reason: "NOTHING_TO_POST" };
  }

  const gate = booksGate(input.date, await getBooksStartDate(tx, input.companyId));
  if (!gate.post) {
    const reversal = await reverseActive();
    return reversal ? { status: "REVERSED_ONLY", reversal } : { status: "SKIPPED", reason: gate.reason };
  }

  if (active) {
    const { lines: desired } = await resolveLines(tx, input.companyId, input.lines);
    const current = await tx.journalLine.findMany({ where: { journalEntryId: active.id } });
    if (active.date.getTime() === input.date.getTime() && sameLines(current, desired)) {
      return { status: "UNCHANGED", entry: active };
    }
    await reverseActive();
  }
  return postJournalEntry(tx, { ...input, lines: input.lines });
}

// -------------------------------------------------------------- balances

export type LedgerTotals = { debit: number; credit: number };

/** Σ debits and credits per Ledger Account of the Company's Book (or `bookRef`'s) (optionally from `from` and/or up to `asOf`, both inclusive). */
export async function getLedgerTotals(
  db: Db,
  companyId: string,
  options: { from?: Date; asOf?: Date; ledgerAccountIds?: string[]; bookRef?: string } = {},
): Promise<Map<string, LedgerTotals>> {
  const where: Prisma.JournalLineWhereInput = {
    companyId,
    ...(options.bookRef ? { bookRef: options.bookRef } : COMPANY_BOOK),
    ...(options.asOf || options.from
      ? {
          date: {
            ...(options.from ? { gte: options.from } : {}),
            ...(options.asOf ? { lte: options.asOf } : {}),
          },
        }
      : {}),
    ...(options.ledgerAccountIds ? { ledgerAccountId: { in: options.ledgerAccountIds } } : {}),
  };
  if (usePostgres) return ledgerTotalsOnPostgres(db, companyId, options);
  const rows = await db.journalLine.groupBy({
    by: ["ledgerAccountId"],
    where,
    _sum: { debit: true, credit: true },
  });
  return new Map(
    rows.map((r) => [r.ledgerAccountId, { debit: r._sum?.debit ?? 0, credit: r._sum?.credit ?? 0 }]),
  );
}

/**
 * TICKETS 92 AND 94: `getLedgerTotals` on PostgreSQL. ONE ROW PER LEDGER ACCOUNT crosses the wire, and
 * each total is exactly `exactSum` (src/utils/exact-sum.ts) of the same lines, bit for bit.
 *
 * Why not `SUM(debit)`: PostgreSQL's SUM(float8) adds left to right in whatever order its scan meets
 * the rows, so one fixture totals a few ulps apart from one build to the next (ticket 92, measured).
 * Why not `SUM(debit::numeric)`: PostgreSQL 16's float8 -> numeric cast keeps 15 significant digits
 * (0.30000000000000004 -> 0.3, 1e16+2 -> 1e16), so that is the sum of rounded DECIMALS, not of the
 * stored doubles; it differs from exactSum (0.1 + 0.2: 0.3 against 0.30000000000000004) and can lose
 * whole units above 1e15. Measured: scripts/m2/measure-94-ledger-totals-in-sql.ts.
 *
 * What it does instead: every stored double IS exactly sign * m * 2^e with an integer m < 2^53. The
 * statement reads m and e from the IEEE-754 bits (float8send), adds the m's EXACTLY per (account,
 * side, e) as bigint -> numeric, scales each group by 2^e EXACTLY in numeric (2^e, or 5^-e * 10^e when
 * e < 0: both exact, measured for every e a double can have), adds the groups exactly, and converts
 * that exact numeric to float8 once. numeric -> float8 goes through the full decimal text and strtod,
 * which rounds correctly, ties to even (measured, with half-way cases). The double comes back as its
 * 8 bytes (float8send), so no text formatting or extra_float_digits setting can round it again.
 *
 * Refusals match exactSum's: a NaN or infinite line is reported and refused here; a total too large
 * for a double makes PostgreSQL raise "value out of range", and the call throws.
 */
async function ledgerTotalsOnPostgres(
  db: Db,
  companyId: string,
  options: { from?: Date; asOf?: Date; ledgerAccountIds?: string[]; bookRef?: string },
): Promise<Map<string, LedgerTotals>> {
  // The same window getLedgerTotals' `where` states for Prisma. Dates bind as their UTC wall clock
  // against the TIMESTAMP(3) column, which is how Prisma itself writes and compares a DateTime. The
  // statement is text with bound parameters ($n), never interpolated values: a nested Prisma.sql is
  // not usable here, because the PostgreSQL client is a second generated client whose runtime does not
  // recognise the first one's Sql objects (measured: it bound the fragment as a jsonb parameter).
  const values: unknown[] = [companyId];
  const bind = (v: unknown, cast = "") => `$${values.push(v)}${cast}`;
  const filters = [`company_id = $1`];
  filters.push(options.bookRef ? `book_ref = ${bind(options.bookRef)}` : `book_ref IS NULL`);
  if (options.from) filters.push(`"date" >= ${bind(options.from.toISOString(), "::timestamp(3)")}`);
  if (options.asOf) filters.push(`"date" <= ${bind(options.asOf.toISOString(), "::timestamp(3)")}`);
  if (options.ledgerAccountIds) filters.push(`ledger_account_id = ANY(${bind(options.ledgerAccountIds, "::text[]")})`);
  // Db is typed from the MongoDB client, which has no SQL; on PostgreSQL the client is the second
  // generated client (lib/prisma.ts), and $queryRawUnsafe is its own.
  const sql = db as unknown as { $queryRawUnsafe: <T>(query: string, ...values: unknown[]) => Promise<T> };
  const rows = await sql.$queryRawUnsafe<{ id: string; debit: Uint8Array | null; credit: Uint8Array | null; nonfinite: bigint }[]>(
    `
    -- One pass over the lines. OFFSET 0 keeps PostgreSQL from inlining q, which would decode each
    -- double once per expression that uses it (measured 2.7x slower).
    WITH q AS (
      SELECT ledger_account_id AS a,
             ('x' || encode(float8send(debit), 'hex'))::bit(64)::bigint AS bd,
             ('x' || encode(float8send(credit), 'hex'))::bit(64)::bigint AS bc
      FROM journal_line
      WHERE ${filters.join(" AND ")}
      OFFSET 0
    ), grp AS (
      -- Per account and biased exponent: the signed significands, added exactly (bigint -> numeric).
      -- 2047 is the exponent of NaN and the infinities only, so a group there is a non-finite line.
      SELECT a,
             GROUPING((bd >> 52) & 2047) = 0 AS is_debit,
             CASE WHEN GROUPING((bd >> 52) & 2047) = 0 THEN (bd >> 52) & 2047 ELSE (bc >> 52) & 2047 END AS er,
             CASE WHEN GROUPING((bd >> 52) & 2047) = 0
                  THEN SUM((CASE WHEN bd < 0 THEN -1 ELSE 1 END) * (CASE WHEN (bd >> 52) & 2047 = 0 THEN bd & 4503599627370495 ELSE (bd & 4503599627370495) | 4503599627370496 END))
                  ELSE SUM((CASE WHEN bc < 0 THEN -1 ELSE 1 END) * (CASE WHEN (bc >> 52) & 2047 = 0 THEN bc & 4503599627370495 ELSE (bc & 4503599627370495) | 4503599627370496 END))
             END AS m
      FROM q
      GROUP BY GROUPING SETS ((a, (bd >> 52) & 2047), (a, (bc >> 52) & 2047))
    ), tot AS (
      -- Each group scaled by 2^e exactly (e = er - 1075; -1074 for subnormals), then added exactly.
      SELECT a, is_debit,
             SUM(CASE WHEN er = 2047 THEN 0
                      WHEN er = 0 THEN m * power(5::numeric, 1074) * 1e-1074
                      WHEN er >= 1075 THEN m * power(2::numeric, er - 1075)
                      ELSE m * power(5::numeric, 1075 - er) * ('1e' || (er - 1075)::text)::numeric END) AS t,
             COUNT(*) FILTER (WHERE er = 2047) AS nonfinite
      FROM grp GROUP BY 1, 2
    )
    SELECT a AS id,
           float8send((MAX(t) FILTER (WHERE is_debit))::float8) AS debit,
           float8send((MAX(t) FILTER (WHERE NOT is_debit))::float8) AS credit,
           SUM(nonfinite)::bigint AS nonfinite
    FROM tot
    GROUP BY a
    HAVING SUM(nonfinite) = 0
    UNION ALL
    SELECT a, NULL, NULL, SUM(nonfinite)::bigint FROM tot GROUP BY a HAVING SUM(nonfinite) > 0`,
    ...values,
  );
  const out = new Map<string, LedgerTotals>();
  for (const r of rows) {
    if (Number(r.nonfinite) > 0 || !r.debit || !r.credit) {
      throw new Error(`getLedgerTotals: Ledger Account ${r.id} has a journal line amount that is not a finite number (NaN or infinite)`);
    }
    out.set(r.id, { debit: float8FromBytes(r.debit), credit: float8FromBytes(r.credit) });
  }
  return out;
}

/** The double whose 8 big-endian IEEE-754 bytes (PostgreSQL's float8send) these are; -0 comes back as 0, as exactSum's does. */
export function float8FromBytes(bytes: Uint8Array): number {
  if (bytes.length !== 8) throw new Error(`float8FromBytes: expected 8 bytes, got ${bytes.length}`);
  const x = new DataView(bytes.buffer, bytes.byteOffset, 8).getFloat64(0, false);
  if (!Number.isFinite(x)) throw new Error(`float8FromBytes: ${x} is not a finite total`);
  return x === 0 ? 0 : x;
}
