import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";

// Cash & Bank balances change only through postCashAndBank (cash-and-bank-posting.service.ts).

/**
 * Tier 2 M2 (BASELINE-CUTOVER-plan.md D2, §7.3): receipt numbers keep their
 * format, RCP-<4-digit year>-<5+ digit sequence>, but come from a per-Company,
 * per-year counter instead of count + 1. The counter starts above the highest
 * sequence already issued with that year prefix (the floor), so a new receipt
 * never reuses a number a customer holds. Historical duplicates stay as they are.
 */
export const RECEIPT_NUMBER_KIND = "RECEIPT";
export const formatReceiptNumber = (year4: string, seq: number) => `RCP-${year4}-${String(seq).padStart(5, "0")}`;

/** Highest RCP-YYYY-N sequence the Company already holds for this year prefix. */
async function receiptNumberFloor(companyId: string, year4: string): Promise<number> {
  const prefix = `RCP-${year4}-`;
  const rows = await prisma.financialPayment.findMany({
    where: { companyId, receiptNumber: { startsWith: prefix } },
    select: { receiptNumber: true },
  });
  let max = 0;
  for (const r of rows) {
    const tail = r.receiptNumber.slice(prefix.length);
    if (/^\d+$/.test(tail) && Number(tail) > max) max = Number(tail);
  }
  return max;
}

/**
 * The next receipt number. Pass the Payment's transaction as `db`: the number
 * is then taken in the same transaction as the Payment, so a refused Payment
 * uses no number. One atomic $inc, so two Payments never share a number; a
 * number already held (a historical or user-typed one) is skipped.
 */
export async function generateReceiptNumber(companyId: string, db: Db = prisma as unknown as Db): Promise<string> {
  const year4 = String(new Date().getFullYear());
  const counterId = await ensureDocumentNumberCounter(companyId, RECEIPT_NUMBER_KIND, year4, () => receiptNumberFloor(companyId, year4));
  return takeNextNumber(
    db,
    counterId,
    (seq) => formatReceiptNumber(year4, seq),
    async (receiptNumber) => !!(await db.financialPayment.findFirst({ where: { companyId, receiptNumber }, select: { id: true } })),
  );
}

/**
 * Release condition 1 (ledger review of M2): a typed receipt number that a
 * receipt of this Company already holds. The partial unique index sees only
 * receipts created from the cutoff T, so this is checked here for all of them.
 */
export class ReceiptNumberTakenError extends Error {
  readonly code = "RECEIPT_NUMBER_TAKEN";
  constructor(readonly receiptNumber: string) {
    super(`Receipt number ${receiptNumber} is already used`);
    this.name = "ReceiptNumberTakenError";
  }
}

/**
 * The receipt number for a new Payment. Call it inside the Payment's own
 * transaction, as `db`. A typed number is used as typed only if no receipt of
 * the Company holds it: created before or after T, deleted or not (a customer
 * may still hold a deleted receipt). Otherwise ReceiptNumberTakenError. With
 * nothing typed, the next counter number (generateReceiptNumber).
 */
export async function resolveReceiptNumber(
  companyId: string,
  typed: string | null | undefined,
  db: Db,
): Promise<string> {
  const receiptNumber = typed?.trim();
  if (!receiptNumber) return generateReceiptNumber(companyId, db);
  const held = await db.financialPayment.findFirst({ where: { companyId, receiptNumber }, select: { id: true } });
  if (held) throw new ReceiptNumberTakenError(receiptNumber);
  return receiptNumber;
}

type Db = Prisma.TransactionClient;

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

/**
 * Tier 2 M3 (BASELINE-CUTOVER-plan.md D3, round 3 R3-5 default): new invoice
 * numbers are INV-<2-digit year>-<6-digit sequence>, from a per-Company counter.
 * The old numbers were random 4-digit INV-YY-NNNN; they are never renumbered,
 * and the wider format cannot collide with them. The year is still the
 * server's (UTC in production), as before.
 */
export const INVOICE_NUMBER_KIND = "INVOICE";
const NEW_INVOICE_NUMBER = /^INV-(\d{2})-(\d{6})$/;
export const formatInvoiceNumber = (year2: string, seq: number) => `INV-${year2}-${String(seq).padStart(6, "0")}`;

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
async function takeNextNumber(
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

/** Highest INV-YY-NNNNNN sequence the Company already holds for this year. */
async function invoiceNumberFloor(companyId: string, year2: string): Promise<number> {
  const rows = await prisma.invoice.findMany({
    where: { companyId, invoiceNumber: { startsWith: `INV-${year2}-` } },
    select: { invoiceNumber: true },
  });
  let max = 0;
  for (const r of rows) {
    const m = NEW_INVOICE_NUMBER.exec(r.invoiceNumber);
    if (m && Number(m[2]) > max) max = Number(m[2]);
  }
  return max;
}

/**
 * The next invoice number. Pass the caller's transaction as `db` when the
 * invoice is created inside one. The increment is one atomic update, so two
 * callers never get the same number, in a transaction or not; a number whose
 * invoice is then not saved is skipped (a gap, never a duplicate). A number
 * already held by an invoice is skipped too, so a collision cannot fail the
 * request.
 */
export async function generateInvoiceNumber(companyId: string, db: Db = prisma as unknown as Db): Promise<string> {
  const year2 = String(new Date().getFullYear()).slice(-2);
  const counterId = await ensureDocumentNumberCounter(companyId, INVOICE_NUMBER_KIND, year2, () => invoiceNumberFloor(companyId, year2));
  return takeNextNumber(
    db,
    counterId,
    (seq) => formatInvoiceNumber(year2, seq),
    async (invoiceNumber) => !!(await db.invoice.findFirst({ where: { companyId, invoiceNumber }, select: { id: true } })),
  );
}

/**
 * Primary payment status only. Overdue is orthogonal (due date) and shown as a
 * badge in the UI — never replace PARTIALLY_PAID with OVERDUE.
 */
export function computeInvoiceStatus(
  totalAmount: number,
  paidAmount: number,
  dueDate: Date,
  cancelled = false,
): "PENDING" | "PARTIALLY_PAID" | "PAID" | "OVERDUE" | "CANCELLED" {
  if (cancelled) return "CANCELLED";
  if (paidAmount >= totalAmount) return "PAID";
  if (paidAmount > 0) return "PARTIALLY_PAID";
  return dueDate < new Date() ? "OVERDUE" : "PENDING";
}
