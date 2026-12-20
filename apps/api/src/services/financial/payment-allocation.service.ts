import { FinancialPaymentStatus, type Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import {
  allocatePaymentsChronologically,
  emptyCharges,
  invoiceChargeAmounts,
  resolveAllocation,
  storedPaymentCharges,
  sumCharges,
  type ChargeAmounts,
  type InvoiceChargeFields,
  type PaymentChargeFields,
} from "./charges";
import { syncRentScheduleFromInvoice } from "./invoice.service";

const paymentChargeSelect = {
  id: true,
  amount: true,
  paidAt: true,
  invoiceId: true,
  allocatedRent: true,
  allocatedDeposit: true,
  allocatedWater: true,
  allocatedElectricity: true,
  allocatedWaste: true,
} as const;

/** Split of a new Payment against its Invoice, continuing from earlier payments. */
export async function resolveNewPaymentAllocation(input: {
  companyId: string;
  invoice: (InvoiceChargeFields & { id: string }) | null;
  amount: number;
  requested?: Partial<ChargeAmounts>;
  /** Gateway payments already taken: excess goes to rent instead of being rejected. */
  allowOverpayment?: boolean;
  /** The transaction the Payment is recorded in, when the split is made inside it. */
  db?: Pick<Prisma.TransactionClient, "financialPayment">;
}): Promise<ChargeAmounts> {
  if (!input.invoice) {
    return resolveAllocation({ amount: input.amount, charges: null, requested: input.requested });
  }
  const charges = invoiceChargeAmounts(input.invoice);
  const prior = await (input.db ?? prisma).financialPayment.findMany({
    where: {
      companyId: input.companyId,
      invoiceId: input.invoice.id,
      isDeleted: false,
      status: { not: FinancialPaymentStatus.REFUNDED },
    },
    select: paymentChargeSelect,
    orderBy: [{ paidAt: "asc" }, { id: "asc" }],
  });
  let priorPaid = emptyCharges();
  for (const split of allocatePaymentsChronologically(charges, prior).values()) {
    priorPaid = sumCharges(priorPaid, split);
  }
  return resolveAllocation({
    amount: input.amount,
    charges,
    priorPaid,
    requested: input.requested,
    allowOverpayment: input.allowOverpayment,
  });
}

type AllocatablePayment = PaymentChargeFields & {
  id: string;
  invoiceId: string | null;
  invoice?: (InvoiceChargeFields & { id: string }) | null;
};

/**
 * Split of each payment by charge. Stored splits are used as recorded; legacy
 * payments are replayed rent-first against their Invoice with all its siblings.
 */
export async function chargeSplitsForPayments(
  companyId: string,
  payments: AllocatablePayment[],
  /** Brief 9 B1: the client to read through; today's callers pass none (the app's client). */
  db: Pick<typeof prisma, "financialPayment"> = prisma,
): Promise<Map<string, ChargeAmounts>> {
  const result = new Map<string, ChargeAmounts>();
  const legacyInvoiceIds = new Set<string>();

  for (const p of payments) {
    const stored = storedPaymentCharges(p);
    if (stored) result.set(p.id, stored);
    else if (p.invoiceId && p.invoice) legacyInvoiceIds.add(p.invoiceId);
    else result.set(p.id, { ...emptyCharges(), RENT: p.amount });
  }
  if (legacyInvoiceIds.size === 0) return result;

  const invoiceById = new Map(
    payments.filter((p) => p.invoice).map((p) => [p.invoice!.id, p.invoice!] as const),
  );
  const siblings = await db.financialPayment.findMany({
    where: {
      companyId,
      isDeleted: false,
      status: { not: FinancialPaymentStatus.REFUNDED },
      invoiceId: { in: [...legacyInvoiceIds] },
    },
    select: paymentChargeSelect,
    orderBy: [{ paidAt: "asc" }, { id: "asc" }],
  });
  const byInvoice = new Map<string, typeof siblings>();
  for (const row of siblings) {
    const list = byInvoice.get(row.invoiceId!) ?? [];
    list.push(row);
    byInvoice.set(row.invoiceId!, list);
  }
  for (const [invoiceId, rows] of byInvoice) {
    const invoice = invoiceById.get(invoiceId)!;
    for (const [id, split] of allocatePaymentsChronologically(invoiceChargeAmounts(invoice), rows)) {
      if (!result.has(id)) result.set(id, split);
    }
  }
  for (const p of payments) {
    if (!result.has(p.id)) result.set(p.id, { ...emptyCharges(), RENT: p.amount });
  }
  return result;
}

/**
 * After a Payment's transaction committed: refresh the Rent Schedule period its
 * Invoice covers (a derived view; the Invoice itself, the Owner Ledger and the
 * books were updated inside the transaction by recordPaymentInBooks).
 */
export async function afterPaymentCommitted(invoice: Parameters<typeof syncRentScheduleFromInvoice>[0] | null) {
  if (!invoice) return;
  try {
    await syncRentScheduleFromInvoice(invoice);
  } catch (err) {
    logger.error("Rent Schedule refresh failed (payment recorded):", err);
  }
}

/** Charge split of a request body's optional per-charge allocation fields. */
export function requestedAllocation(body: {
  allocatedRent?: number;
  allocatedDeposit?: number;
  allocatedWater?: number;
  allocatedElectricity?: number;
  allocatedWaste?: number;
}): Partial<ChargeAmounts> | undefined {
  const req: Partial<ChargeAmounts> = {};
  if (body.allocatedRent != null) req.RENT = body.allocatedRent;
  if (body.allocatedDeposit != null) req.SECURITY_DEPOSIT = body.allocatedDeposit;
  if (body.allocatedWater != null) req.WATER = body.allocatedWater;
  if (body.allocatedElectricity != null) req.ELECTRICITY = body.allocatedElectricity;
  if (body.allocatedWaste != null) req.WASTE = body.allocatedWaste;
  return Object.keys(req).length ? req : undefined;
}
