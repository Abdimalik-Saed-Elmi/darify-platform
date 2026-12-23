/**
 * An association's Book and its accounts (brief 8 section E; ADR-009, ADR-045; contract A7).
 *
 * ADR-009: "Books (the Company's own, plus one per Association)". An association's
 * money is kept in its own Book, never in the Company's: every Ledger Account,
 * Journal Entry and Journal Line of the association carries
 * `bookRef = "assoc:<associationId>"`, and rows of the Company's own Book never
 * carry the field (`COMPANY_BOOK` in books.service.ts). So:
 * - the Company's trial balance, chart, journal list and Manual Journals are unchanged;
 * - each association Book balances on its own, because `writeEntry` refuses an
 *   entry whose lines are in two Books;
 * - the three-way reconciliation is per association Book.
 *
 * The fund is a Ledger Account (no new JournalLine dimension). One fund per
 * association in this slice. The accounts, found or created here and nowhere
 * else, so C (levies) and D (payments) never invent accounts or codes:
 *
 *   LEVIES_RECEIVABLE  ASSET      what owners still owe on levies
 *   FUND               LIABILITY  the association's fund, held for the owners,
 *                                 never Company income (ADR-046, R5-A2-1a)
 *   OWNER_CREDIT       LIABILITY  payments received beyond the levies they paid
 *   bank               ASSET      the Cash & Bank mirror of Association.moneyAccountId,
 *                                 moved into (or created in) the association's Book
 *
 * The postings C and D write against them, all in the association's Book:
 *   levy issued     Dr LEVIES_RECEIVABLE / Cr FUND                      (date: Levy.periodStart)
 *   levy payment    Dr bank / Cr LEVIES_RECEIVABLE (applied) / Cr OWNER_CREDIT (excess)  (date: paidAt)
 *   credit applied  Dr OWNER_CREDIT / Cr LEVIES_RECEIVABLE              (date: the levy's periodStart)
 *
 * Conventions of the chart: addressed by a stable `uniqueKey`
 * (`<companyId>:assoc:<associationId>:<ROLE>`, beside `<companyId>:<systemKey>` and
 * `<companyId>:cash:<accountId>`), built in, and with no code, like a Cash & Bank
 * Account's Ledger Account (RUN-DECISION: the smaller option on codes).
 *
 * books may not read the Association record (books reads only core and
 * platform), so the caller in `assoc` passes the money Account id and the name;
 * see `src/business/assoc/association-books.ts`.
 */
import type { Prisma } from "@prisma/client";
import { createLedgerAccount } from "./books.service";
import { cashAndBankLedgerSeed, type LedgerAccountSeed } from "./chart-of-accounts";
import { JournalRuleError, type LedgerAccountKind } from "./journal-rules";
import { isEmptyOpeningLine } from "@/services/financial/cash-and-bank-rules";

type Db = Prisma.TransactionClient;

export const ASSOCIATION_ACCOUNT = {
  LEVIES_RECEIVABLE: "LEVIES_RECEIVABLE",
  FUND: "FUND",
  OWNER_CREDIT: "OWNER_CREDIT",
} as const;
export type AssociationAccountRole = (typeof ASSOCIATION_ACCOUNT)[keyof typeof ASSOCIATION_ACCOUNT];

export const ASSOCIATION_ACCOUNT_DEFS: readonly { role: AssociationAccountRole; kind: LedgerAccountKind; name: string }[] = [
  { role: "LEVIES_RECEIVABLE", kind: "ASSET", name: "Levies Receivable" },
  { role: "FUND", kind: "LIABILITY", name: "Association Fund" },
  { role: "OWNER_CREDIT", kind: "LIABILITY", name: "Owner Credit" },
];

/** The Book of an association. Opaque to books: books never reads the Association. */
export function associationBookRef(associationId: string): string {
  return `assoc:${associationId}`;
}

/** brief 9 AS (A1 C-6): the association's one Fund, as the `fundRef` on every line of its Book. A reserve fund later gets its own suffix. */
export function associationFundRef(associationId: string): string {
  return `${associationBookRef(associationId)}:fund`;
}

export function associationLedgerUniqueKey(companyId: string, associationId: string, role: AssociationAccountRole): string {
  return `${companyId}:assoc:${associationId}:${role}`;
}

/** The Ledger Accounts an association's Book needs (pure). */
export function planAssociationAccounts(
  companyId: string,
  associationId: string,
  associationName?: string | null,
): (LedgerAccountSeed & { role: AssociationAccountRole; bookRef: string })[] {
  const suffix = associationName?.trim() ? ` – ${associationName.trim()}` : "";
  return ASSOCIATION_ACCOUNT_DEFS.map((d) => ({
    role: d.role,
    uniqueKey: associationLedgerUniqueKey(companyId, associationId, d.role),
    kind: d.kind,
    name: `${d.name}${suffix}`.slice(0, 80),
    code: null,
    systemKey: null,
    cashAndBankAccountId: null,
    isBuiltIn: true,
    bookRef: associationBookRef(associationId),
  }));
}

export type AssociationAccounts = {
  /** The association's Book: every posting C and D make carries it (through these accounts). */
  bookRef: string;
  /** brief 9 AS (A1 C-6): the Fund every line of those postings carries. */
  fundRef: string;
  leviesReceivableId: string;
  fundId: string;
  ownerCreditId: string;
  /** The bank's Ledger Account (the Cash & Bank mirror of moneyAccountId, in the association's Book). */
  bankAccountId?: string;
  /** The books money Account itself (Account.id), for cash & bank postings. */
  moneyAccountId?: string;
};

/**
 * Put the association's bank money Account in its Book: its Cash & Bank Ledger
 * Account is created there, or moved there if the chart seeded one in the
 * Company's Book that has never posted. Refuses an account that already holds
 * Company money or belongs to another association: never a silent fallback to
 * the Company's Book. Once the account is in the Book (`Account.bookRef`),
 * `postCashAndBank` lets nothing but that association's levy money into it.
 */
async function ensureAssociationBank(db: Db, companyId: string, bookRef: string, moneyAccountId: string): Promise<string> {
  const account = await db.account.findFirst({
    where: { id: moneyAccountId, companyId, isDeleted: false },
    select: { id: true, bookRef: true, balance: true },
  });
  if (!account) throw new JournalRuleError("The association's Cash & Bank Account was not found");
  if (account.bookRef && account.bookRef !== bookRef) {
    throw new JournalRuleError("This Cash & Bank Account already belongs to another association's Book");
  }
  let ledger = await db.ledgerAccount.findFirst({
    where: { companyId, cashAndBankAccountId: moneyAccountId },
    select: { id: true, bookRef: true },
  });
  if (ledger && ledger.bookRef && ledger.bookRef !== bookRef) {
    throw new JournalRuleError("This Cash & Bank Account's Ledger Account is in another Book");
  }
  // ----- brief 16 P3-B -----
  // An account not yet in this Book comes in only if it has never moved any money. Asked whether or
  // not the chart has given it a Ledger Account yet (before, an account with none was not asked).
  // "Never moved money" is: no Journal Line; a balance of nothing; and no Cash & Bank movement other
  // than the Opening Balance line of 0 that creating an account always writes (`isEmptyOpeningLine`).
  // Before, that line alone refused every account made on the Cash & Bank screen, so no association
  // could be given an account at all (Brief 16 defect 4).
  const alreadyInBook = ledger ? ledger.bookRef === bookRef : account.bookRef === bookRef;
  if (!alreadyInBook) {
    const [lines, movements] = await Promise.all([
      ledger ? db.journalLine.count({ where: { companyId, ledgerAccountId: ledger.id } }) : 0,
      db.accountTransaction.findMany({
        where: { companyId, accountId: moneyAccountId },
        select: { amount: true, referenceType: true },
      }),
    ]);
    // Exactly 0, not "rounds to 0 cents" (ledger review F6): 0.004 of Company money is Company money.
    const balance = account.balance || 0;
    if (lines > 0 || balance !== 0 || movements.some((m) => !isEmptyOpeningLine(m))) {
      throw new JournalRuleError(
        "This Cash & Bank Account already holds Company money; an association banks into an account of its own",
      );
    }
  }
  // ----- end brief 16 P3-B -----
  if (ledger && !ledger.bookRef) {
    ledger = await db.ledgerAccount.update({ where: { id: ledger.id }, data: { bookRef }, select: { id: true, bookRef: true } });
  }
  if (!ledger) {
    ledger = await createLedgerAccount(db, companyId, { ...cashAndBankLedgerSeed(companyId, moneyAccountId), bookRef });
  }
  // Ledger review F5: this write of the Account document, made whenever the account is taken, is what makes two
  // requests at once safe. Every Cash & Bank writer increments the same document, so a take racing a receipt (or
  // another take) ends in a write conflict and one of them is aborted. Never make it conditional on anything else.
  if (!account.bookRef) await db.account.update({ where: { id: account.id }, data: { bookRef } });
  return ledger.id;
}

/**
 * Find or create the association's Book accounts (idempotent; safe under a race
 * through the unique `uniqueKey`), and its bank's Ledger Account.
 */
export async function ensureAssociationAccounts(
  db: Db,
  input: { companyId: string; associationId: string; moneyAccountId?: string | null; associationName?: string | null },
): Promise<AssociationAccounts> {
  const bookRef = associationBookRef(input.associationId);
  const ids = {} as Record<AssociationAccountRole, string>;
  for (const seed of planAssociationAccounts(input.companyId, input.associationId, input.associationName)) {
    const { role, ...ledgerSeed } = seed;
    const found = await db.ledgerAccount.findFirst({
      where: { companyId: input.companyId, uniqueKey: ledgerSeed.uniqueKey },
      select: { id: true },
    });
    ids[role] = found ? found.id : (await createLedgerAccount(db, input.companyId, ledgerSeed)).id;
  }
  const out: AssociationAccounts = {
    bookRef,
    fundRef: associationFundRef(input.associationId),
    leviesReceivableId: ids.LEVIES_RECEIVABLE,
    fundId: ids.FUND,
    ownerCreditId: ids.OWNER_CREDIT,
  };
  if (input.moneyAccountId) {
    out.bankAccountId = await ensureAssociationBank(db, input.companyId, bookRef, input.moneyAccountId);
    out.moneyAccountId = input.moneyAccountId;
  }
  return out;
}

// ----- brief 9 AS (A2 E-5, E-9) -----
export type AssociationAccountsFound = {
  bookRef: string;
  fundRef: string;
  /** Undefined when the account was never created (nothing has posted to it): its balance is 0. */
  leviesReceivableId?: string;
  fundId?: string;
  ownerCreditId?: string;
  /** EVERY Cash & Bank Ledger Account in the Book, current and former banks alike (E-5). */
  bankLedgerAccountIds: string[];
  /** Every Cash & Bank money Account (books Account) in the Book (E-2). */
  moneyAccountIds: string[];
};

/**
 * The association's Book accounts, looked up and never created or moved (E-9: a control does not
 * write to what it checks). For the reconciliation; postings keep using ensureAssociationAccounts.
 */
export async function findAssociationAccounts(
  db: Db,
  input: { companyId: string; associationId: string },
): Promise<AssociationAccountsFound> {
  const bookRef = associationBookRef(input.associationId);
  const ledgers = await db.ledgerAccount.findMany({
    where: { companyId: input.companyId, bookRef },
    select: { id: true, uniqueKey: true, cashAndBankAccountId: true },
  });
  const byRole = (role: AssociationAccountRole) =>
    ledgers.find((l) => l.uniqueKey === associationLedgerUniqueKey(input.companyId, input.associationId, role))?.id;
  const money = await db.account.findMany({ where: { companyId: input.companyId, bookRef }, select: { id: true } });
  return {
    bookRef,
    fundRef: associationFundRef(input.associationId),
    leviesReceivableId: byRole("LEVIES_RECEIVABLE"),
    fundId: byRole("FUND"),
    ownerCreditId: byRole("OWNER_CREDIT"),
    bankLedgerAccountIds: ledgers.filter((l) => !!l.cashAndBankAccountId).map((l) => l.id),
    moneyAccountIds: money.map((m) => m.id),
  };
}
// ----- end brief 9 AS -----
