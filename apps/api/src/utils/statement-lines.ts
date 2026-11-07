/**
 * Statement line assembly (pure, no Prisma, no module meaning).
 *
 * Lifted out of PM (brief 8 section E, contract R1) so every Module may build a
 * statement the same way: an opening balance, dated lines, a running balance
 * after each line, totals and a closing balance.
 *
 * Lifted from:
 * - `src/services/report/tenant-statement.service.ts` (opening balance, lines
 *   sorted by date, running balance, totals, closing balance);
 * - `src/services/owner-ledger.service.ts` `recalculateOwnerRunningBalances`
 *   (the Owner Ledger's running balance, which is PM's owner statement as
 *   delivered: GET /admin/owners/:ownerId/ledger).
 * Both now call this file, so there is one implementation.
 *
 * Arithmetic is exactly PM's: `running = round(running + debit - credit)` for
 * a debit-normal statement (a tenant owes), `round(running + credit - debit)`
 * for a credit-normal one (an Owner is owed). PM passes its two-decimal
 * `round2`; a Module that keeps integer minor units (ADR-010) passes nothing,
 * and every sum stays an exact integer.
 */

export type StatementEntry = {
  date: Date;
  description: string;
  reference: string;
  debit: number;
  credit: number;
};

export type StatementLine<E extends StatementEntry = StatementEntry> = E & { balance: number };

export type StatementAssembly<E extends StatementEntry = StatementEntry> = {
  openingBalance: number;
  closingBalance: number;
  totalDebit: number;
  totalCredit: number;
  lines: StatementLine<E>[];
};

export type StatementOptions = {
  /** The side on which the balance grows. DEBIT: what the party owes. CREDIT: what the party is owed. */
  normal?: "DEBIT" | "CREDIT";
  /** Rounding applied after each step and to the totals. Default: none (integer minor units). */
  round?: (n: number) => number;
};

const identity = (n: number) => n;

/** Entries in date order; entries on the same instant keep the order they were given in (stable). */
export function sortStatementEntries<E extends { date: Date }>(entries: E[]): E[] {
  return entries.sort((a, b) => a.date.getTime() - b.date.getTime());
}

/**
 * The running balance after each line, from `openingBalance`, in the order
 * given (callers sort first when the source is not already ordered).
 */
export function assembleStatement<E extends StatementEntry>(
  openingBalance: number,
  entries: readonly E[],
  options: StatementOptions = {},
): StatementAssembly<E> {
  const round = options.round ?? identity;
  const creditNormal = options.normal === "CREDIT";
  let running = openingBalance;
  let totalDebit = 0;
  let totalCredit = 0;
  const lines: StatementLine<E>[] = [];
  for (const e of entries) {
    totalDebit += e.debit;
    totalCredit += e.credit;
    running = creditNormal ? round(running + e.credit - e.debit) : round(running + e.debit - e.credit);
    lines.push({ ...e, balance: running });
  }
  return {
    openingBalance,
    closingBalance: running,
    totalDebit: round(totalDebit),
    totalCredit: round(totalCredit),
    lines,
  };
}
