import { randomInt } from "crypto";
import prisma from "@/lib/prisma";

// Cash & Bank balances change only through postCashAndBank (cash-and-bank-posting.service.ts).

export async function generateReceiptNumber(companyId: string): Promise<string> {
  const count = await prisma.financialPayment.count({ where: { companyId } });
  const seq = String(count + 1).padStart(5, "0");
  const year = new Date().getFullYear();
  return `RCP-${year}-${seq}`;
}

export async function generateInvoiceNumber(companyId: string): Promise<string> {
  const year = String(new Date().getFullYear()).slice(-2);
  const maxAttempts = 20;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const digits = String(randomInt(0, 10000)).padStart(4, "0");
    const invoiceNumber = `INV-${year}-${digits}`;

    const existing = await prisma.invoice.findFirst({
      where: { companyId, invoiceNumber },
      select: { id: true },
    });
    if (!existing) {
      return invoiceNumber;
    }
  }

  throw new Error("Unable to generate a unique invoice number");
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
