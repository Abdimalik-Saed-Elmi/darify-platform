/**
 * WHAT A UNIQUE VIOLATION NAMES, ON EITHER ENGINE (P3 F1, Finding D of
 * docs/plans/phase-3/02-remaining-money.md).
 *
 * Measured, not assumed (docs/docs/findings/P3-F1-pg-money-guards/p2002-meta.json,
 * Prisma 6.12.0 through src/lib/prisma.ts on PostgreSQL 16.16):
 *
 *   MongoDB     code P2002, meta.target = the index NAME, a string, e.g.
 *               "FinancialPayment_companyId_receiptNumber_key" - it carries the camelCase fields.
 *               (What the existing recognisers were written against and their mongo tests feed;
 *               not re-measured by F1. Both of its matches are kept as they were.)
 *   PostgreSQL  code P2002, meta.target = the snake_case COLUMNS, an array, e.g.
 *               ["company_id", "receipt_number"] - for a Prisma-declared @@unique AND for a raw
 *               partial index alike. The index name does not appear anywhere in the error.
 *
 * So a recogniser that tests for a camelCase field or a MongoDB index name answers false on
 * PostgreSQL, and the 409 it exists to produce becomes a 500. These helpers accept both shapes.
 * Pure; no client import.
 */

/** The entries a P2002 names (meta.target, or the message when there is no target); null if `err` is not a P2002. */
export function uniqueViolationTarget(err: unknown): string[] | null {
  if (!err || typeof err !== "object" || (err as { code?: unknown }).code !== "P2002") return null;
  const target = (err as { meta?: { target?: unknown } }).meta?.target;
  if (Array.isArray(target)) return target.map(String);
  if (typeof target === "string") return [target];
  const message = (err as { message?: unknown }).message;
  return typeof message === "string" ? [message] : [];
}

/** A Prisma field name as its PostgreSQL column: receiptNumber -> receipt_number (schema.postgres.prisma's @map rule). */
export const columnOf = (field: string): string => field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

const namesColumn = (entry: string, column: string) => entry === column || entry.includes(`\`${column}\``);

/**
 * True when the P2002 names `field`: MongoDB's index name contains it, or PostgreSQL's column list
 * holds its column (a message fallback names columns in backticks).
 */
export function uniqueViolationNamesField(err: unknown, field: string): boolean {
  const target = uniqueViolationTarget(err);
  if (!target) return false;
  const column = columnOf(field);
  return target.some((entry) => entry.includes(field) || namesColumn(entry, column));
}

/**
 * True when the P2002 came from ONE index: on MongoDB by its name, on PostgreSQL by exactly its
 * columns (PostgreSQL does not report the name, so the column set is what identifies it).
 */
export function uniqueViolationIsIndex(err: unknown, mongoIndexName: string, fields: string[]): boolean {
  const target = uniqueViolationTarget(err);
  if (!target) return false;
  if (target.some((entry) => entry.includes(mongoIndexName))) return true;
  const want = fields.map(columnOf).sort().join(",");
  return [...target].sort().join(",") === want;
}

/**
 * True when PostgreSQL refused a write by ONE named exclusion constraint (SQLSTATE 23P01). Prisma 6.12 has no
 * code for it: it comes as a PrismaClientUnknownRequestError with no `code` and no `meta`, whose message carries
 * `PostgresError { code: "23P01", message: "conflicting key value violates exclusion constraint \"<name>\"", ... }`.
 * MongoDB has no such constraint, so this is always false there.
 */
export function violatesExclusionConstraint(err: unknown, constraint: string): boolean {
  if (!err || typeof err !== "object") return false;
  const message = (err as { message?: unknown }).message;
  return typeof message === "string" && message.includes('PostgresError { code: "23P01"') && message.includes(`exclusion constraint \\"${constraint}\\"`);
}
