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
};

export type ReconciliationCheck = "THREE_WAY" | "RECEIVABLE" | "OWNER_CREDIT" | "BOOK_BALANCE" | "NOT_INTEGER";

export type ReconciliationResult = ReconciliationSides & {
  ownersMinor: number;
  differenceMinor: number;
  status: "MATCHED" | "MISMATCH";
  failed: ReconciliationCheck[];
  mismatches: string[];
};

const fmt = (minor: number) => {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
};

export function reconcile(sides: ReconciliationSides): ReconciliationResult {
  const failed: ReconciliationCheck[] = [];
  const mismatches: string[] = [];
  for (const [k, v] of Object.entries(sides)) {
    if (!Number.isSafeInteger(v)) {
      failed.push("NOT_INTEGER");
      mismatches.push(`${k} is not an integer number of minor units (${v})`);
    }
  }
  const ownersMinor = sides.arrearsMinor - sides.ownerCreditMinor;
  const differenceMinor = sides.bankMinor - (sides.fundMinor - ownersMinor);
  if (differenceMinor !== 0) {
    failed.push("THREE_WAY");
    mismatches.push(
      `THREE_WAY: bank ${fmt(sides.bankMinor)} != fund ${fmt(sides.fundMinor)} - owners ${fmt(ownersMinor)} (arrears ${fmt(sides.arrearsMinor)}, owner credit ${fmt(sides.ownerCreditMinor)}); difference ${fmt(differenceMinor)}`,
    );
  }
  if (sides.booksReceivableMinor !== sides.arrearsMinor) {
    failed.push("RECEIVABLE");
    mismatches.push(
      `RECEIVABLE: books levies receivable ${fmt(sides.booksReceivableMinor)} != owners' arrears ${fmt(sides.arrearsMinor)}; difference ${fmt(sides.booksReceivableMinor - sides.arrearsMinor)}`,
    );
  }
  if (sides.booksOwnerCreditMinor !== sides.ownerCreditMinor) {
    failed.push("OWNER_CREDIT");
    mismatches.push(
      `OWNER_CREDIT: books owner credit ${fmt(sides.booksOwnerCreditMinor)} != owners' unapplied payments ${fmt(sides.ownerCreditMinor)}; difference ${fmt(sides.booksOwnerCreditMinor - sides.ownerCreditMinor)}`,
    );
  }
  if (sides.bookNetMinor !== 0) {
    failed.push("BOOK_BALANCE");
    mismatches.push(`BOOK_BALANCE: the association's Book does not balance: debits - credits = ${fmt(sides.bookNetMinor)}`);
  }
  return {
    ...sides,
    ownersMinor,
    differenceMinor,
    status: failed.length === 0 ? "MATCHED" : "MISMATCH",
    failed,
    mismatches,
  };
}
