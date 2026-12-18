import { usePostgres } from "./db-provider";
import { uniqueViolationIsIndex } from "./unique-violation";

/**
 * #223: A "CREATE IT, OR USE THE ONE A CONCURRENT REQUEST JUST MADE" INSERT THAT LOST, INSIDE A TRANSACTION.
 *
 * On MongoDB the second of two transactions that insert one key is aborted with a write conflict (P2034) and its
 * runner (withCashAndBankTransaction) runs it again; the re-run finds the row. On PostgreSQL the second insert waits
 * for the first to commit and then fails as a unique violation (P2002), and a failed statement aborts the whole
 * transaction: reading the winner's row with the same client fails too (25P02), an error no runner retries. Measured
 * on both engines: docs/docs/findings/P3-223-books-first-use.
 *
 * So, on PostgreSQL and inside a transaction only, this throws MongoDB's answer, a write conflict the runner
 * recognises. Anywhere else it returns, and the caller does what it did before. Call it only where losing the insert
 * means "start again and see the other request's row", and name the unique `field` that insert can lose on: any other
 * error is thrown as it came, so a unique violation that is a refusal (a duplicate name, a second receipt number)
 * stays P2002 and is never retried.
 */
export function throwIfTransactionIsLost(db: unknown, err: unknown, field: string): void {
  // A transaction client has no $transaction of its own; the app's client has.
  const insideTransaction = typeof (db as { $transaction?: unknown }).$transaction !== "function";
  if (!usePostgres || !insideTransaction) return;
  if (!uniqueViolationIsIndex(err, `_${field}_key`, [field])) throw err;
  throw Object.assign(new Error("Write conflict: another request created the same row at the same moment"), { code: "P2034", cause: err });
}
