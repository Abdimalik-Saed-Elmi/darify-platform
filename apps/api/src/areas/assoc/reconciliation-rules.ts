/**
 * The three-way reconciliation (ADR-001 / ADR-045 control 4), as pure rules.
 * Integer minor units only (ADR-010); a difference of one cent is a mismatch.
 *
 * Per association, as at the period end, three sides from two independent records:
 *
 *   bank    the books: the association bank Ledger Account (the Cash & Bank
 *           mirror of Association.moneyAccountId), sum(debit) - sum(credit)
 *   fund    the books: the association FUND Ledger Account, sum(credit) - sum(debit)
 *   owners  the source documents (Levy, LevyPayment, LevyAllocation), never the
 *           books: arrears (levies less what was applied to them) less owner
 *           credit (payments not applied to a levy, a liability)
 *
 * The identity, the accrual reading of "bank = sum of fund balances = sum of
 * owner balances and liabilities": every unit of money in the bank is either
 * fund money already collected or an owner's credit held as a liability, so
 *
 *   bank = fund - arrears + ownerCredit = fund - owners           (check THREE_WAY)
 *
 * and the books' own control accounts must agree with the owners' register:
 *
 *   books LEVIES_RECEIVABLE (Dr - Cr) = arrears                  (check RECEIVABLE)
 *   books OWNER_CREDIT      (Cr - Dr) = ownerCredit              (check OWNER_CREDIT)
 *
 * and the association's Book (contract A7) balances on its own:
 *
 *   sum over the Book's lines of (debit - credit) = 0             (check BOOK_BALANCE)
 *
 * brief 9 AS (A2 E-3): in a Book of exactly these four accounts, THREE_WAY is implied by
 * BOOK_BALANCE + RECEIVABLE + OWNER_CREDIT (BOOK_BALANCE is bank + LR - fund - OC = 0), so it adds
 * no information by itself, and neither bank nor fund was compared with anything outside the
 * journal. The `independent` sides below tie each term to a record the journal did not write:
 *
 *   FUND_LEVIED    fund = sum of Levies counted by periodEnd (documents)       ties the fund term
 *   BANK_RECEIVED  bank = sum of payments counted by periodEnd (documents)     ties the bank term
 *   CASH           sum of bank lines (every date) = sum of AccountTransactions on the association's
 *                  money Accounts (the Cash & Bank record), both read at the time of the run (E-2)
 *   FOREIGN_CASH   no AccountTransaction on those Accounts was written by anything but a levy
 *                  payment or its cancellation (E-2: rent landing in the association's bank)
 *   OVER_APPLIED   no levy is paid beyond its amount (E-6)
 *   RUN_TOTAL      each counted LevyRun: its Levies + its exclusions = its budget, and its Levies
 *                  number its levyCount (E-3: a levy deleted together with its journal); and every
 *                  counted Levy stands on one of those runs (re-check NEW-1: a levy, with its
 *                  journal, that no run issued)
 *   LEVY_NUMBERS   the association's levy-number counters (DocumentNumberCounter kind ASSOC_LEVY,
 *                  one per year, `lastNumber` advanced only inside the Levy's own transaction) against
 *                  the Levies that exist: for each counter, the Levies numbered LVY-<year>-… are
 *                  exactly the sequences 1..lastNumber, each held once (re-check NEW-2: a whole run
 *                  deleted with its Levies and journals leaves the counter ahead of the Levies)
 *
 * What none of them can catch, stated (E-3): a payment recorded twice, or keyed as 20,000 for
 * 2,000, writes the document, the cash and the journal from the same input, so all three agree.
 * Only a bank statement imported from outside (R6-E-4) catches that. NOT_INTEGER cannot trip on
 * this code's inputs (journal sides go through toCents, documents are Int); it is kept as a guard.
 *
 * Stated likewise for LEVY_NUMBERS (NEW-2): the counter is the independent record, so a deletion
 * that also removes or rewinds the counter (the whole year's counter row, or `lastNumber` set back
 * by hand) is invisible to it, and so is a year in which no Levy was ever issued. A run deleted
 * with its budget, its Levies, its journals AND its counter can only be caught by a record kept
 * outside this database (R6-E-4's bank statement, or the owners' own notices).
 *
 * THREE_WAY catches money in the bank that the fund and owners cannot explain
 * (a posting from the association's bank to a non-association account, or the
 * reverse); RECEIVABLE and OWNER_CREDIT catch a levy, payment or allocation
 * whose document and posting disagree. Together a one-cent error anywhere in
 * the chain fails at least one check.
 */

export type ReconciliationSides = {
  bankMinor: number;
  fundMinor: number;
  arrearsMinor: number;
  ownerCreditMinor: number;
  booksReceivableMinor: number;
  booksOwnerCreditMinor: number;
  /** Σ(debit - credit) over every line of the association's Book: 0 when the Book balances on its own. */
  bookNetMinor: number;
  /** brief 9 AS: absent only in a caller that predates them (the pure tests of the four-term identity). */
  independent?: IndependentSides;
};

export type ReconciliationCheck =
  | "THREE_WAY"
  | "RECEIVABLE"
  | "OWNER_CREDIT"
  | "BOOK_BALANCE"
  | "NOT_INTEGER"
  // brief 9 AS (A2 E-2, E-3, E-6)
  | "FUND_LEVIED"
  | "BANK_RECEIVED"
  | "CASH"
  | "FOREIGN_CASH"
  | "OVER_APPLIED"
  | "RUN_TOTAL"
  // brief 9 AS (re-check NEW-2)
  | "LEVY_NUMBERS";

/** brief 9 AS (A2 E-2, E-3, E-6): sides read from records the journal did not write. */
export type IndependentSides = {
  leviedMinor: number;
  receivedMinor: number;
  cashRecordMinor: number;
  booksBankNowMinor: number;
  foreignCashCount: number;
  overAppliedMinor: number;
  /** One line per counted LevyRun whose Levies do not add up to it, and per counted Levy with no run behind it. */
  runTotalProblems: string[];
  /**
   * brief 9 AS (re-check NEW-2): one line per levy-number counter whose Levies are not exactly
   * 1..lastNumber. Absent only in a caller that predates it (the pure tests of the earlier ties).
   */
  levyNumberProblems?: string[];
};

export type ReconciliationResult = ReconciliationSides & {
  ownersMinor: number;
  differenceMinor: number;
  status: "MATCHED" | "MISMATCH";
  failed: ReconciliationCheck[];
  mismatches: string[];
  /**
   * brief 9 AS (R6-C-2): the identity with all four terms, printed whether it matched or not, so
   * whoever reads it at eleven at night sees which term moved without reading the code.
   */
  identity: string;
  /** Every check run, with its own terms, passed or failed. */
  checks: { check: ReconciliationCheck; ok: boolean; line: string }[];
};

const fmt = (minor: number) => {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
};

export function reconcile(sides: ReconciliationSides): ReconciliationResult {
  const failed: ReconciliationCheck[] = [];
  const mismatches: string[] = [];
  const checks: ReconciliationResult["checks"] = [];
  const check = (name: ReconciliationCheck, ok: boolean, line: string) => {
    checks.push({ check: name, ok, line });
    if (!ok) {
      failed.push(name);
      mismatches.push(line);
    }
  };
  const ind = sides.independent;
  const numbers: [string, unknown][] = [
    ...Object.entries(sides).filter(([k]) => k !== "independent"),
    ...(ind ? Object.entries(ind).filter(([k]) => k !== "runTotalProblems" && k !== "levyNumberProblems") : []),
  ];
  for (const [k, v] of numbers) {
    if (!Number.isSafeInteger(v)) {
      failed.push("NOT_INTEGER");
      mismatches.push(`${k} is not an integer number of minor units (${v})`);
    }
  }
  const ownersMinor = sides.arrearsMinor - sides.ownerCreditMinor;
  const differenceMinor = sides.bankMinor - (sides.fundMinor - ownersMinor);
  const identity =
    `bank ${fmt(sides.bankMinor)} ${differenceMinor === 0 ? "=" : "!="} fund ${fmt(sides.fundMinor)} - arrears ${fmt(sides.arrearsMinor)} ` +
    `+ owner credit ${fmt(sides.ownerCreditMinor)} (= ${fmt(sides.fundMinor - ownersMinor)}); difference ${fmt(differenceMinor)}`;
  const eq = (a: number, b: number) => (a === b ? "=" : "!=");
  check("THREE_WAY", differenceMinor === 0, `THREE_WAY: ${identity}`);
  check(
    "RECEIVABLE",
    sides.booksReceivableMinor === sides.arrearsMinor,
    `RECEIVABLE: books levies receivable ${fmt(sides.booksReceivableMinor)} ${eq(sides.booksReceivableMinor, sides.arrearsMinor)} owners' arrears ${fmt(sides.arrearsMinor)}; difference ${fmt(sides.booksReceivableMinor - sides.arrearsMinor)}`,
  );
  check(
    "OWNER_CREDIT",
    sides.booksOwnerCreditMinor === sides.ownerCreditMinor,
    `OWNER_CREDIT: books owner credit ${fmt(sides.booksOwnerCreditMinor)} ${eq(sides.booksOwnerCreditMinor, sides.ownerCreditMinor)} owners' unapplied payments ${fmt(sides.ownerCreditMinor)}; difference ${fmt(sides.booksOwnerCreditMinor - sides.ownerCreditMinor)}`,
  );
  check(
    "BOOK_BALANCE",
    sides.bookNetMinor === 0,
    sides.bookNetMinor === 0
      ? "BOOK_BALANCE: the association's Book balances (debits - credits = 0.00)"
      : `BOOK_BALANCE: the association's Book does not balance: debits - credits = ${fmt(sides.bookNetMinor)}`,
  );
  if (ind) {
    const tie = (name: ReconciliationCheck, left: string, l: number, right: string, r: number) =>
      check(name, l === r, `${name}: ${left} ${fmt(l)} ${eq(l, r)} ${right} ${fmt(r)}; difference ${fmt(l - r)}`);
    tie("FUND_LEVIED", "books fund", sides.fundMinor, "levies issued (documents)", ind.leviedMinor);
    tie("BANK_RECEIVED", "books bank", sides.bankMinor, "payments received less cancelled (documents)", ind.receivedMinor);
    tie("CASH", "books bank, every date, now", ind.booksBankNowMinor, "Cash & Bank record of the association's Accounts, now", ind.cashRecordMinor);
    check(
      "FOREIGN_CASH",
      ind.foreignCashCount === 0,
      `FOREIGN_CASH: ${ind.foreignCashCount} Cash & Bank movement(s) on the association's Accounts were not written by a levy payment or its cancellation`,
    );
    check("OVER_APPLIED", ind.overAppliedMinor === 0, `OVER_APPLIED: levies paid beyond their amount by ${fmt(ind.overAppliedMinor)}`);
    check(
      "RUN_TOTAL",
      ind.runTotalProblems.length === 0,
      ind.runTotalProblems.length
        ? `RUN_TOTAL: ${ind.runTotalProblems.join("; ")}`
        : "RUN_TOTAL: every counted levy run adds up to its budget, and every counted levy stands on one",
    );
    if (ind.levyNumberProblems) {
      check(
        "LEVY_NUMBERS",
        ind.levyNumberProblems.length === 0,
        ind.levyNumberProblems.length
          ? `LEVY_NUMBERS: ${ind.levyNumberProblems.join("; ")}`
          : "LEVY_NUMBERS: every levy-number counter is matched by the Levies 1..lastNumber",
      );
    }
  }
  return {
    ...sides,
    ownersMinor,
    differenceMinor,
    status: failed.length === 0 ? "MATCHED" : "MISMATCH",
    failed,
    mismatches,
    identity,
    checks,
  };
}
