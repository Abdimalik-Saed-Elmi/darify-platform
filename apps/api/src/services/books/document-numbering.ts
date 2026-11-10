import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";

/**
 * Document numbering for every Module (brief 8 lift, contract §2): a per-Company
 * counter for each kind and period (DocumentNumberCounter, books), created on
 * first use at a floor, then advanced by one atomic $inc.
 *
 * Lifted unchanged from src/services/financial/account-ledger.service.ts (Tier 2
 * M2/M3, ledger-reviewed). PM's receipt and invoice numbers call it; assoc's
 * levy numbers call it with their own kind. Behaviour is exactly M2/M3's:
 *   - the counter is created outside any caller transaction, with lastNumber =
 *     floor(), safe when two requests create it at once (P2002);
 *   - the number is taken through `db` (the caller's transaction or the global
 *     client); a counter the open transaction cannot see is reported as a write
 *     conflict (P2034), so the retrying runner re-runs the transaction;
 *   - a candidate already held (isTaken) is skipped, never reused.
 */

type Db = Prisma.TransactionClient;

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

/**
 * The Company's counter for this kind and period, created on first use with
 * lastNumber = `floor()` (the highest number already issued in the counter's
 * format). Uses the global client, outside any caller transaction, and is safe
 * when two requests create it at once.
 */
export async function ensureDocumentNumberCounter(
  companyId: string,
  kind: string,
  period: string,
  floor: () => Promise<number>,
): Promise<string> {
  const find = () => prisma.documentNumberCounter.findFirst({ where: { companyId, kind, period }, select: { id: true } });
  const existing = await find();
  if (existing) return existing.id;
  try {
    const created = await prisma.documentNumberCounter.create({
      data: { companyId, kind, period, lastNumber: await floor() },
      select: { id: true },
    });
    return created.id;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const raced = await find();
    if (!raced) throw err;
    return raced.id;
  }
}

/**
 * Take the next number from a counter through `db` (the caller's transaction,
 * or the global client). A counter created outside an already-started
 * transaction is not in that transaction's snapshot (MongoDB reads at a
 * snapshot), so it is reported as a write conflict (P2034): the retrying
 * runner (withCashAndBankTransaction) re-runs the transaction, which then sees
 * it. Skips numbers already held. The same device as supplier-bill.service.ts.
 */
export async function takeNextNumber(
  db: Db,
  counterId: string,
  format: (seq: number) => string,
  taken: (candidate: string) => Promise<boolean>,
): Promise<string> {
  const visible = await db.documentNumberCounter.findFirst({ where: { id: counterId }, select: { id: true } });
  if (!visible) {
    throw Object.assign(new Error("Write conflict: the number counter was created outside this transaction"), { code: "P2034" });
  }
  for (let i = 0; i < 1000; i++) {
    const { lastNumber } = await db.documentNumberCounter.update({
      where: { id: counterId },
      data: { lastNumber: { increment: 1 } },
      select: { lastNumber: true },
    });
    const candidate = format(lastNumber);
    if (!(await taken(candidate))) return candidate;
  }
  throw new Error("Unable to allocate a free document number");
}

export type NextDocumentNumberInput = {
  companyId: string;
  /** The document kind, e.g. "RECEIPT", "INVOICE", "LEVY". Stored on rows: never rename one. */
  kind: string;
  /** The counter's period, e.g. "2025" (receipts) or "25" (invoices). */
  period: string;
  /** The highest sequence already issued in this kind's format, read on first use only. */
  floor: () => Promise<number>;
  /** The printed number for a sequence. Default: the sequence itself. */
  format?: (seq: number) => string;
  /** True when a document already holds the candidate; it is then skipped. Default: never. */
  isTaken?: (candidate: string) => Promise<boolean>;
};

/**
 * The next document number of a kind for a Company (contract §2). Pass the
 * document's own transaction as `db`, so a refused document uses no number.
 */
export async function nextDocumentNumber(db: Db, input: NextDocumentNumberInput): Promise<string> {
  const counterId = await ensureDocumentNumberCounter(input.companyId, input.kind, input.period, input.floor);
  return takeNextNumber(db, counterId, input.format ?? ((seq) => String(seq)), input.isTaken ?? (async () => false));
}

/**
 * The highest numeric tail among `numbers` that start with `prefix`: the floor
 * for a counter whose format is `<prefix><digits>`. Anything else (a typed
 * number, another format) is ignored. M2's receipt floor rule, lifted.
 */
export function highestSequence(numbers: Iterable<string>, prefix: string): number {
  let max = 0;
  for (const n of numbers) {
    if (!n.startsWith(prefix)) continue;
    const tail = n.slice(prefix.length);
    if (/^\d+$/.test(tail) && Number(tail) > max) max = Number(tail);
  }
  return max;
}
