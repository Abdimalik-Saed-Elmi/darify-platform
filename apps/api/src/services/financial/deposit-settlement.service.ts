import { FinancialPaymentStatus, type Prisma } from "@prisma/client";
import { notTrue, nullOrUnset } from "@/utils/mongo-filters";
import prisma from "@/lib/prisma";
import { calendarMonthKey } from "@/services/report/billing-month-attribution";
import { toCents } from "@/services/books/journal-rules";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import {
  DEPOSIT_SETTLEMENT_REFERENCE,
  postDepositSettlement,
  recordPaymentInBooks,
} from "@/services/financial/rent-postings.service";
import { generateReceiptNumber } from "./account-ledger.service";
import { chargeSplitsForPayments } from "./payment-allocation.service";
import {
  allocatePaymentsChronologically,
  chargesToPaymentFields,
  emptyCharges,
  invoiceChargeAmounts,
} from "./charges";
import {
  applyDepositToUnpaidRent,
  settleSecurityDeposit,
  type DepositSettlement,
} from "./deposit-settlement";

/** Settling a deposit onto rent needs an Account the deposit was paid into; the user is told so. */
export const NO_DEPOSIT_ACCOUNT = "No Cash & Bank Account to record the deposit application against";

export { DEPOSIT_SETTLEMENT_REFERENCE };
const DEPOSIT_PAYMENT_METHOD = "Security deposit";

const paymentChargeSelect = {
  id: true,
  amount: true,
  paidAt: true,
  accountId: true,
  fromSecurityDeposit: true,
  invoiceId: true,
  allocatedRent: true,
  allocatedDeposit: true,
  allocatedWater: true,
  allocatedElectricity: true,
  allocatedWaste: true,
  invoice: {
    select: {
      id: true,
      includesSecurityDeposit: true,
      rentAmount: true,
      securityDepositAmount: true,
      waterAmount: true,
      electricityAmount: true,
      wasteAmount: true,
      totalAmount: true,
    },
  },
} as const;

/**
 * Security Deposit still held on a lease: the deposit share of its Payments,
 * less any deposit already applied to unpaid rent.
 */
export async function securityDepositHeld(
  companyId: string,
  leaseId: string,
  /** Brief 9 B1: the client to read through (the handover's transaction); today's callers pass none. */
  db: Prisma.TransactionClient = prisma,
): Promise<number> {
  const payments = await db.financialPayment.findMany({
    where: {
      companyId,
      leaseId,
      isDeleted: false,
      status: { not: FinancialPaymentStatus.REFUNDED },
    },
    select: paymentChargeSelect,
    orderBy: [{ paidAt: "asc" }, { id: "asc" }],
  });
  const cash = payments.filter((p) => !p.fromSecurityDeposit);
  const splits = await chargeSplitsForPayments(companyId, cash, db);
  let held = 0;
  for (const split of splits.values()) held += split.SECURITY_DEPOSIT;
  for (const p of payments) if (p.fromSecurityDeposit) held -= p.amount;
  return Math.round(Math.max(0, held) * 100) / 100;
}

/** Rent still owed on each open Invoice of a lease, oldest due first. */
async function openRentByInvoice(companyId: string, leaseId: string) {
  const invoices = await prisma.invoice.findMany({
    where: {
      companyId,
      leaseId,
      isDeleted: false,
      status: { in: ["PENDING", "PARTIALLY_PAID", "OVERDUE"] },
    },
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
    include: {
      payments: {
        where: { isDeleted: false, status: { not: FinancialPaymentStatus.REFUNDED } },
        orderBy: [{ paidAt: "asc" }, { id: "asc" }],
      },
    },
  });
  return invoices.map((inv) => {
    const charges = invoiceChargeAmounts(inv);
    let rentPaid = 0;
    for (const split of allocatePaymentsChronologically(charges, inv.payments).values()) {
      rentPaid += split.RENT;
    }
    return {
      invoiceId: inv.id,
      rentOwed: Math.max(0, Math.round((charges.RENT - rentPaid) * 100) / 100),
      periodStartDate: inv.periodStartDate,
      unitId: inv.unitId,
      tenantId: inv.tenantId,
    };
  });
}

export type DepositSettlementPlan = DepositSettlement & {
  held: number;
  rentApplications: Array<{ invoiceId: string; amount: number }>;
};

/**
 * Work out a move-out settlement. Throws with a user-facing message when the
 * deductions exceed the deposit held or the unpaid-rent deduction exceeds the
 * rent actually owed.
 */
export async function planDepositSettlement(input: {
  companyId: string;
  leaseId: string;
  unpaidRent?: number | null;
  damages?: number | null;
  cleaning?: number | null;
  other?: number | null;
}): Promise<DepositSettlementPlan> {
  const held = await securityDepositHeld(input.companyId, input.leaseId);
  const settlement = settleSecurityDeposit({ held, ...input });
  const open = await openRentByInvoice(input.companyId, input.leaseId);
  const rentApplications = applyDepositToUnpaidRent(settlement.unpaidRentToOwner, open);
  return { held, ...settlement, rentApplications };
}

async function getOrCreateDepositPaymentMethod(db: Prisma.TransactionClient, companyId: string) {
  const existing = await db.paymentMethod.findFirst({
    where: { companyId, isDeleted: false, name: { equals: DEPOSIT_PAYMENT_METHOD, mode: "insensitive" } },
  });
  if (existing) return existing;
  return db.paymentMethod.create({
    data: {
      companyId,
      name: DEPOSIT_PAYMENT_METHOD,
      description: "Security Deposit applied to unpaid rent at move-out",
      isActive: true,
    },
  });
}

/** The Cash & Bank Account that received the lease's deposit (else any active account). */
async function depositAccountId(
  db: Prisma.TransactionClient,
  companyId: string,
  leaseId: string,
): Promise<string | null> {
  const withDeposit = await db.financialPayment.findFirst({
    where: {
      companyId,
      leaseId,
      isDeleted: false,
      AND: [notTrue("fromSecurityDeposit", "FinancialPayment")],
      invoice: { includesSecurityDeposit: true },
    },
    orderBy: { paidAt: "desc" },
    select: { accountId: true },
  });
  if (withDeposit) return withDeposit.accountId;
  const any = await db.account.findFirst({
    where: { companyId, isDeleted: false, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return any?.id ?? null;
}

/**
 * Carry out a planned settlement while the lease is terminated, inside the
 * termination's transaction (all or nothing):
 * - the unpaid-rent deduction is recorded as Payments "from security deposit"
 *   on the open Invoices (closing them, so no reminders and no second rent
 *   posting later); each posts its rent share to the Owner like any Payment and
 *   moves Security Deposits Held → Tenant Receivable. No Cash & Bank entry — the
 *   cash was already received as the deposit.
 * - the damage deduction is credited to the Owner (once per lease); cleaning and
 *   other deductions stay with the Company (Other Income).
 * The refund to the Tenant is posted with its cash by the caller.
 */
export async function applyDepositSettlement(
  tx: Prisma.TransactionClient,
  input: {
    companyId: string;
    leaseId: string;
    unitId: string;
    buildingId?: string | null;
    plan: DepositSettlementPlan;
    recordedById?: string | null;
    now?: Date;
    /**
     * The move-out date the user typed (`terminatedAt ?? moveOutDate`), which dates the deductions'
     * Journal Entry (the owner, 18 November 2026). Only the ENTRY: the "from security deposit"
     * Payments below keep `now`, because moving their `paidAt` would move where
     * `allocatePaymentsChronologically` puts them - a change to figures, not dates, and its own turn.
     *
     * Why it matters: `opening-balances.service.ts` decides whether a move-out's deductions are
     * pre-start by reading exactly this date. Dating the entry `now` instead let the books and the
     * Opening Balances disagree about which side of the line a move-out fell on - the same fault the
     * Security Deposit refund had, found the same way.
     */
    settledAt?: Date | null;
  },
): Promise<void> {
  const { plan } = input;
  const now = input.now ?? new Date();
  if (plan.rentApplications.length > 0) {
    const method = await getOrCreateDepositPaymentMethod(tx, input.companyId);
    const accountId = await depositAccountId(tx, input.companyId, input.leaseId);
    if (!accountId) throw new Error(NO_DEPOSIT_ACCOUNT);
    for (const app of plan.rentApplications) {
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: app.invoiceId } });
      // M2: one receipt number per Payment row, from the counter, in this transaction.
      const receiptNumber = await generateReceiptNumber(input.companyId, tx);
      const allocation = { ...emptyCharges(), RENT: app.amount };
      const payment = await tx.financialPayment.create({
        data: {
          companyId: input.companyId,
          invoiceId: invoice.id,
          tenantId: invoice.tenantId,
          unitId: invoice.unitId,
          leaseId: input.leaseId,
          amount: app.amount,
          billedAmount: invoice.totalAmount,
          ...chargesToPaymentFields(allocation),
          fromSecurityDeposit: true,
          paymentMethodId: method.id,
          accountId,
          paymentMonth: calendarMonthKey(invoice.periodStartDate, await companyTimeZone(tx, input.companyId)),
          paidAt: now,
          status: toCents(app.amount) >= toCents(invoice.balance) ? "PAID" : "PARTIAL",
          receiptNumber,
          notes: "Unpaid rent settled from the security deposit at move-out",
          recordedById: input.recordedById ?? undefined,
        },
      });
      await recordPaymentInBooks(tx, {
        companyId: input.companyId,
        payment,
        allocation,
        recordedById: input.recordedById,
      });
    }
  }

  await postDepositSettlement(tx, {
    companyId: input.companyId,
    leaseId: input.leaseId,
    unitId: input.unitId,
    buildingId: input.buildingId,
    damages: plan.damagesToOwner,
    retainedByCompany: plan.retainedByCompany,
    date: input.settledAt ?? now,
    recordedById: input.recordedById,
  });
}
