import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";

// Cash & Bank balances change only through postCashAndBank (cash-and-bank-posting.service.ts).

export async function generateReceiptNumber(companyId: string): Promise<string> {
  const count = await prisma.financialPayment.count({ where: { companyId } });
  const seq = String(count + 1).padStart(5, "0");
  const year = new Date().getFullYear();
  return `RCP-${year}-${seq}`;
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
  for (let i = 0; i < 1000; i++) {
    const { lastNumber } = await db.documentNumberCounter.update({
      where: { id: counterId },
      data: { lastNumber: { increment: 1 } },
      select: { lastNumber: true },
    });
    const invoiceNumber = formatInvoiceNumber(year2, lastNumber);
    const taken = await db.invoice.findFirst({ where: { companyId, invoiceNumber }, select: { id: true } });
    if (!taken) return invoiceNumber;
  }
  throw new Error("Unable to allocate a free invoice number");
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
