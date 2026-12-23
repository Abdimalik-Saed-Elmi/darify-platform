import type { Prisma } from "@prisma/client";
import { assertBooksOpenFor } from "@/services/books/books.service";
import { JournalRuleError } from "@/services/books/journal-rules";
import { assertNotHoldingDepositTransfer, PAYMENT_OWNER_LEDGER_REFERENCE } from "@/services/financial/rent-postings.service";
import { repostInvoicePayments } from "@/services/financial/supplier-utility-repost.service";
import { postOwnerRentCollection, reverseOwnerRentCollection } from "@/services/owner-ledger.service";
import { invoiceRentPeriods } from "@/services/financial/rent-periods";
import { applyInOrder } from "@/utils/payment-application";

import { assertResplitKeepsOwner } from "@/business/pm/unit-handover";
import {
  allocatePaymentsChronologically,
  CHARGE_LABELS,
  classifySplitProblem,
  CHARGE_TYPES,
  chargesToPaymentFields,
  emptyCharges,
  invoiceChargeAmounts,
  overpaidCharges,
  type ChargeAmounts,
  type ChargeType,
  type SplitProblemGroup,
} from "./charges";

/**
 * Payment splits that pay a charge more than its Invoice billed (e.g. two
 * payments both put on the Security Deposit): found and listed as errors, and
 * fixed one Payment at a time by choosing its split again. The total paid
 * never changes — only which charges it settled.
 */

type Db = Prisma.TransactionClient;
const round2 = (n: number) => Math.round(n * 100) / 100;

export type SplitProblem = {
  invoiceId: string;
  invoiceNumber: string;
  tenant: string;
  billed: ChargeAmounts;
  over: { type: ChargeType; label: string; billed: number; paid: number }[];
  payments: { id: string; receiptNumber: string; paidAt: Date; amount: number; split: ChargeAmounts; gateway: boolean }[];
  /** A split that would settle the Invoice exactly, oldest Payment first (a suggestion). */
  suggestion: Record<string, ChargeAmounts>;
  /**
   * Round 5 R5-A2-1, the addition (brief 8 A): RENT_OVER_WITHIN_TOTAL is the list staff work, and
   * it can reach empty; OVER_TOTAL is shown apart, acknowledged, with `groupReason`. Fields are
   * added only: the list, its order and every older field are unchanged.
   */
  group: SplitProblemGroup;
  /** Total paid minus total billed (OVER_TOTAL only; 0 otherwise). */
  excess: number;
  /** What is also over inside the total, beyond what `excess` explains (classifySplitProblem). */
  overWithinTotal: number;
  groupReason: string;
};

export const SPLIT_PROBLEM_REASONS: Record<SplitProblemGroup, string> = {
  RENT_OVER_WITHIN_TOTAL:
    "A charge was paid more than the invoice billed while the total paid is within what it billed, so another charge is short by the same amount: a payment was put on the wrong charge (rent taken twice before C5, or a deposit chosen twice). Fix the split now.",
  OVER_TOTAL:
    "The payer paid more than the invoice billed (usually a WaafiPay payment above the balance; M1 records the excess on rent). Expected. No re-split can clear it, and no partial refund may be used to clear it until the partial WaafiPay refund (known-bugs row 11) is fixed in Phase 1 (R5-A2-1a): today's refund would move the Owner's rent into Company income.",
};

/** Every Invoice whose Payments' splits pay a charge more than it billed. */
export async function listSplitProblems(db: Db, companyId: string): Promise<SplitProblem[]> {
  const invoices = await db.invoice.findMany({ where: { companyId, isDeleted: false, status: { not: "CANCELLED" } } });
  const payments = await db.financialPayment.findMany({
    where: { companyId, isDeleted: false, status: { not: "REFUNDED" }, invoiceId: { in: invoices.map((i) => i.id) } },
  });
  const byInvoice = new Map<string, typeof payments>();
  for (const p of payments) if (p.invoiceId) byInvoice.set(p.invoiceId, [...(byInvoice.get(p.invoiceId) ?? []), p]);

  const out: SplitProblem[] = [];
  for (const inv of invoices) {
    const list = (byInvoice.get(inv.id) ?? []).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
    if (list.length === 0) continue;
    const billed = invoiceChargeAmounts(inv);
    // C5 (M1's rule): only a gateway payment being recorded may put its excess on rent
    // (assertNotOverpaid). One gateway payment no longer hides rent paid twice on its Invoice.
    const over = overpaidCharges(billed, list);
    if (!over.length) continue;
    const kind = classifySplitProblem(billed, list, over);
    const splits = allocatePaymentsChronologically(billed, list);
    // Suggestion: settle each charge in the default order, oldest Payment first.
    const left = { ...billed };
    const suggestion: Record<string, ChargeAmounts> = {};
    for (const p of list) {
      const s = emptyCharges();
      // The lifted application order (brief 8 D), charge by charge in CHARGE_TYPES order.
      const { parts, left: amount } = applyInOrder(round2(p.amount), CHARGE_TYPES.map((t) => ({ key: t, owed: left[t] })), round2);
      for (const part of parts) {
        s[part.key] = part.amount;
        left[part.key] = round2(left[part.key] - part.amount);
      }
      if (amount > 0) s.RENT = round2(s.RENT + amount);
      suggestion[p.id] = s;
    }
    out.push({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      tenant: "",
      billed,
      over: over.map((o) => ({ ...o, label: CHARGE_LABELS[o.type] })),
      payments: list.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        paidAt: p.paidAt,
        amount: p.amount,
        split: splits.get(p.id) ?? emptyCharges(),
        gateway: !!p.gatewayReference,
      })),
      suggestion,
      group: kind.group,
      excess: kind.excess,
      overWithinTotal: kind.overWithinTotal,
      groupReason: SPLIT_PROBLEM_REASONS[kind.group],
    });
  }
  if (out.length) {
    const tenants = await db.tenant.findMany({
      where: { id: { in: [...new Set(invoices.filter((i) => out.some((o) => o.invoiceId === i.id)).map((i) => i.tenantId))] } },
      select: { id: true, displayName: true, user: { select: { name: true } } },
    });
    for (const o of out) {
      const inv = invoices.find((i) => i.id === o.invoiceId)!;
      const t = tenants.find((x) => x.id === inv.tenantId);
      o.tenant = t?.user?.name?.trim() || t?.displayName?.trim() || "Unnamed tenant";
    }
  }
  return out;
}

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").trim() || 0);
  if (!Number.isFinite(n) || n < 0) throw new JournalRuleError("Each charge's amount must be zero or more");
  // In cents, or refused: a part of 100.005 is refused, never rounded to 100.01.
  if (round2(n) !== n) throw new JournalRuleError("Each charge's amount must be a number with at most two decimals");
  return n;
};

/**
 * Choose a Payment's split again (admin). The parts must add up to the
 * Payment, and afterwards no charge on its Invoice may be paid more than it
 * billed. Its Owner share is redone with the new rent part, and the Invoice's
 * Payment entries are re-posted on their own dates. Nothing is deleted.
 */
export async function fixPaymentSplit(
  tx: Db,
  input: { companyId: string; paymentId: string; split: Record<string, unknown>; userId?: string | null },
) {
  const { companyId } = input;
  const payment = await tx.financialPayment.findFirst({ where: { id: input.paymentId, companyId, isDeleted: false } });
  if (!payment) throw new JournalRuleError("Payment not found");
  if (!payment.invoiceId) throw new JournalRuleError("This Payment has no Invoice to split against");
  if (payment.fromSecurityDeposit) throw new JournalRuleError("A Security Deposit applied to rent cannot be re-split");
  await assertNotHoldingDepositTransfer(tx, companyId, payment.id); // brief 15 C
  await assertBooksOpenFor(tx, companyId, payment.paidAt, "This Payment");
  const invoice = await tx.invoice.findFirst({ where: { id: payment.invoiceId, companyId } });
  if (!invoice) throw new JournalRuleError("Invoice not found");
  // Brief 8 I, ledger review D2: never move a seller's rent to the buyer of a handed-over Unit.
  const ownerUnitId = payment.unitId ?? invoice.unitId;
  if (ownerUnitId) await assertResplitKeepsOwner(tx, { companyId, unitId: ownerUnitId, paymentId: payment.id });

  const split = emptyCharges();
  for (const t of CHARGE_TYPES) split[t] = num(input.split[t]);
  const total = round2(CHARGE_TYPES.reduce((s, t) => s + split[t], 0));
  if (Math.abs(total - payment.amount) > 0.01) {
    throw new JournalRuleError(`The parts add up to ${total.toFixed(2)}; they must add up to the Payment's ${payment.amount.toFixed(2)}`);
  }

  // The Invoice's payments with this split: none may pay a charge more than it billed.
  const others = await tx.financialPayment.findMany({
    where: { companyId, invoiceId: invoice.id, isDeleted: false, status: { not: "REFUNDED" } },
  });
  const fields = chargesToPaymentFields(split);
  const after = others.map((p) => (p.id === payment.id ? { ...p, ...fields } : p));
  // C5 (M1's rule): a correction takes no new money, so no gateway exemption. Before, one
  // gateway payment on the Invoice let any re-split put rent over, i.e. take rent twice.
  const over = overpaidCharges(invoiceChargeAmounts(invoice), after);
  if (over.length) {
    const o = over[0];
    throw new JournalRuleError(
      `${CHARGE_LABELS[o.type]} would still be paid ${o.paid.toFixed(2)} of ${o.billed.toFixed(2)} billed on ${invoice.invoiceNumber}. Change this or another Payment's split.`,
    );
  }

  await tx.financialPayment.update({ where: { id: payment.id }, data: fields });

  // The Owner's share follows the new rent part.
  const unitId = payment.unitId ?? invoice.unitId;
  await reverseOwnerRentCollection(tx, { companyId, referenceId: payment.id });
  if (unitId && split.RENT > 0) {
    await postOwnerRentCollection(tx, {
      companyId,
      unitId,
      rentAmount: split.RENT,
      referenceType: PAYMENT_OWNER_LEDGER_REFERENCE,
      referenceId: payment.id,
      recordedById: input.userId,
      note: `Rent payment ${payment.receiptNumber} (split corrected)`,
      // Ruling K: the corrected split is judged on the same rent periods as the original.
      feePeriods: invoiceRentPeriods(invoice).map((p) => ({ start: p.periodStart, end: p.periodEnd, amount: p.amount })),
    });
  }
  const reposted = await repostInvoicePayments(tx, companyId, invoice, { reason: "Payment split corrected" });
  return { paymentId: payment.id, split, reposted };
}
