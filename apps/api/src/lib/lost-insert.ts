import { usePostgres } from "./db-provider";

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
 * recognises. Anywhere else it returns, and the caller reads the winner's row as before. Call it only where losing
 * the insert means "use the other request's row": a unique violation that is a refusal (a duplicate name, a second
 * receipt number) stays P2002 and is never retried.
 */
export function throwIfTransactionIsLost(db: unknown, uniqueViolation: unknown): void {
  // A transaction client has no $transaction of its own; the app's client has.
  const insideTransaction = typeof (db as { $transaction?: unknown }).$transaction !== "function";
  if (!usePostgres || !insideTransaction) return;
  throw Object.assign(new Error("Write conflict: another request created the same row at the same moment"), { code: "P2034", cause: uniqueViolation });
}
