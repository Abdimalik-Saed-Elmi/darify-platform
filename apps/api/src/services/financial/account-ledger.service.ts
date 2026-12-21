import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { uniqueViolationNamesField } from "@/lib/unique-violation";
import { ensureDocumentNumberCounter, highestSequence, nextDocumentNumber } from "@/services/books/document-numbering";
import { toCents } from "@/services/books/journal-rules";

// The counter and its floor-on-first-use live in books (brief 8 lift): document-numbering.ts.
export { ensureDocumentNumberCounter } from "@/services/books/document-numbering";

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
  return highestSequence(rows.map((r) => r.receiptNumber), prefix);
}

/**
 * The next receipt number. Pass the Payment's transaction as `db`: the number
 * is then taken in the same transaction as the Payment, so a refused Payment
 * uses no number. One atomic $inc, so two Payments never share a number; a
 * number already held (a historical or user-typed one) is skipped.
 */
export async function generateReceiptNumber(companyId: string, db: Db = prisma as unknown as Db): Promise<string> {
  const year4 = String(new Date().getFullYear());
  return nextDocumentNumber(db, {
    companyId,
    kind: RECEIPT_NUMBER_KIND,
    period: year4,
    floor: () => receiptNumberFloor(companyId, year4),
    format: (seq) => formatReceiptNumber(year4, seq),
    isTaken: async (receiptNumber) => !!(await db.financialPayment.findFirst({ where: { companyId, receiptNumber }, select: { id: true } })),
  });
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
 * A typed receipt number already used: RC1's lookup in the Payment's transaction
 * (any receipt of the Company, before T or after), or M2's P2002 on the receipt-number index
 * (a concurrent typed collision): FinancialPayment_companyId_receiptNumber_key on MongoDB, which
 * names the field in the index name, and financial_payment_company_id_receipt_number_key on
 * PostgreSQL (migration 0005), which reports only the columns ["company_id", "receipt_number"]
 * (P3 F1, measured). Moved here from PaymentController.ts so it can be tested on its own.
 */
export function isReceiptNumberTaken(err: unknown): boolean {
  if (err instanceof ReceiptNumberTakenError) return true;
  return uniqueViolationNamesField(err, "receiptNumber");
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
  return nextDocumentNumber(db, {
    companyId,
    kind: INVOICE_NUMBER_KIND,
    period: year2,
    floor: () => invoiceNumberFloor(companyId, year2),
    format: (seq) => formatInvoiceNumber(year2, seq),
    isTaken: async (invoiceNumber) => !!(await db.invoice.findFirst({ where: { companyId, invoiceNumber }, select: { id: true } })),
  });
}

/**
 * Make an edit that moves an Invoice onto a rent period conflict with every request that issues an Invoice of
 * the Company at the same moment, as two creates do through the number they both take: the counter's row is
 * written and its number is not used. Call it in the edit's transaction, before the period check.
 */
export async function claimInvoiceNumbering(companyId: string, tx: Db): Promise<void> {
  const year2 = String(new Date().getFullYear()).slice(-2);
  const id = await ensureDocumentNumberCounter(companyId, INVOICE_NUMBER_KIND, year2, () => invoiceNumberFloor(companyId, year2));
  const claimed = await tx.documentNumberCounter.updateMany({ where: { id }, data: { updatedAt: new Date() } });
  // The counter was created after this transaction's snapshot: a write conflict, so the runner re-runs it.
  if (claimed.count !== 1) throw Object.assign(new Error("Write conflict: the number counter was created outside this transaction"), { code: "P2034" });
}

/**
 * Primary payment status only. Overdue is orthogonal (due date) and shown as a
 * badge in the UI — never replace PARTIALLY_PAID with OVERDUE.
 * Paid and total are compared in cents: a total stored as 791.6700000000001 is paid by 791.67.
 */
export function computeInvoiceStatus(
  totalAmount: number,
  paidAmount: number,
  dueDate: Date,
  cancelled = false,
): "PENDING" | "PARTIALLY_PAID" | "PAID" | "OVERDUE" | "CANCELLED" {
  if (cancelled) return "CANCELLED";
  if (toCents(paidAmount) >= toCents(totalAmount)) return "PAID";
  if (paidAmount > 0) return "PARTIALLY_PAID";
  return dueDate < new Date() ? "OVERDUE" : "PENDING";
}
