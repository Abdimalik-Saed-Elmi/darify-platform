/**
 * Payment split across an Invoice's charges (rent, Security Deposit, Utility Charges).
 *
 * Default: security deposit → rent → water → electricity → waste against what
 * each charge still owes; overpayment goes to rent. Staff may edit each share;
 * the shares must add up to the paid amount and no non-rent share may exceed
 * what that charge still owes (rent absorbs overpayment).
 */

import {
  CHARGE_TYPES,
  allocatePaymentsChronologically,
  chargesToPaymentFields,
  defaultChargeSplit,
  emptyCharges,
  invoiceChargeAmounts,
  invoiceCollectedCharges,
  nonZeroChargeTypes,
  remainingCharges,
  round2,
  sumCharges,
  validateChargeSplit,
  type ChargeAmounts,
  type ChargeType,
  type InvoiceCollectedFields,
  type PaymentAllocationFields,
  type PaymentChargeFields,
} from "@/lib/charges";

export type InvoiceAllocationFields = InvoiceCollectedFields;

export type PaymentAllocation = {
  /** Amount of each charge billed on the invoice. */
  charges: ChargeAmounts;
  /** Collected on each charge before this payment. */
  priorPaid: ChargeAmounts;
  /** Still owed on each charge before this payment. */
  remaining: ChargeAmounts;
  /** Share of this payment per charge. */
  fromThis: ChargeAmounts;
  /** Still owed on each charge after this payment. */
  stillDueAfter: ChargeAmounts;
};

/** Editable per-charge amounts (controlled input strings). */
export type ChargeSplitDraft = Record<ChargeType, string>;

function positive(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function invoiceCharges(invoice: InvoiceAllocationFields): ChargeAmounts {
  return invoiceChargeAmounts(invoice);
}

/** Collected so far on each charge (server `collected` when present). */
export function invoicePriorPaid(invoice: InvoiceAllocationFields): ChargeAmounts {
  return invoiceCollectedCharges(invoice);
}

export function invoiceRemaining(invoice: InvoiceAllocationFields): ChargeAmounts {
  return remainingCharges(invoiceCharges(invoice), invoicePriorPaid(invoice));
}

/** Charges the split form offers, in display order (rent always included). */
export function splitChargeTypes(invoice: InvoiceAllocationFields): ChargeType[] {
  const types = nonZeroChargeTypes(invoiceCharges(invoice));
  return types.includes("RENT") ? types : ["RENT", ...types];
}

/**
 * True when the invoice carries anything besides rent, so a split is meaningful.
 * (Rent-only invoices send the whole amount as rent.)
 */
export function invoiceHasSplit(invoice: InvoiceAllocationFields): boolean {
  return splitChargeTypes(invoice).length > 1;
}

export function buildAllocation(
  invoice: InvoiceAllocationFields,
  fromThis: ChargeAmounts,
  priorPaid: ChargeAmounts = invoicePriorPaid(invoice),
): PaymentAllocation {
  const charges = invoiceCharges(invoice);
  const remaining = remainingCharges(charges, priorPaid);
  return {
    charges,
    priorPaid,
    remaining,
    fromThis,
    stillDueAfter: remainingCharges(remaining, fromThis),
  };
}

/**
 * Display allocation for an already-recorded payment whose split is known but
 * whose place in the invoice's history is not (no "still due" figures).
 */
export function recordedPaymentAllocation(
  invoice: InvoiceAllocationFields | null | undefined,
  split: ChargeAmounts,
): PaymentAllocation {
  const charges = invoice ? invoiceCharges(invoice) : { ...emptyCharges(), RENT: split.RENT };
  return {
    charges,
    priorPaid: charges,
    remaining: emptyCharges(),
    fromThis: split,
    stillDueAfter: emptyCharges(),
  };
}

/** Default split of a new payment of `amount` against what the invoice still owes. */
export function defaultAllocation(
  invoice: InvoiceAllocationFields,
  amount: number,
): PaymentAllocation {
  const priorPaid = invoicePriorPaid(invoice);
  const remaining = remainingCharges(invoiceCharges(invoice), priorPaid);
  return buildAllocation(invoice, defaultChargeSplit(positive(amount), remaining), priorPaid);
}

/** Draft strings from per-charge amounts (blank when amount is 0). */
export function splitDraftFromCharges(split: ChargeAmounts, amount: number): ChargeSplitDraft {
  const out = {} as ChargeSplitDraft;
  for (const t of CHARGE_TYPES) {
    out[t] = amount > 0 ? String(round2(split[t])) : "";
  }
  return out;
}

export function emptySplitDraft(): ChargeSplitDraft {
  return splitDraftFromCharges(emptyCharges(), 0);
}

/** Default draft for a payment of `amount` (deposit → rent → utilities). */
export function defaultSplitDraft(
  invoice: InvoiceAllocationFields,
  amount: number,
): ChargeSplitDraft {
  const P = positive(amount);
  return splitDraftFromCharges(defaultAllocation(invoice, P).fromThis, P);
}

export function parseSplitDraft(draft: ChargeSplitDraft): ChargeAmounts {
  const out = emptyCharges();
  for (const t of CHARGE_TYPES) {
    const v = parseFloat(draft[t] ?? "");
    out[t] = Number.isFinite(v) ? round2(v) : 0;
  }
  return out;
}

/**
 * Apply an edit to one charge. When exactly two charges are editable the other
 * one is rebalanced so the split keeps adding up to the paid amount.
 */
export function syncSplitDraftOnEdit(
  invoice: InvoiceAllocationFields,
  amount: number,
  draft: ChargeSplitDraft,
  edited: ChargeType,
  raw: string,
): ChargeSplitDraft {
  const next = { ...draft, [edited]: raw };
  const types = splitChargeTypes(invoice);
  const P = positive(amount);
  if (types.length !== 2 || P <= 0) return next;
  const other = types.find((t) => t !== edited);
  if (!other) return next;
  const val = parseFloat(raw);
  const editedVal = Number.isFinite(val) ? Math.max(0, val) : 0;
  let otherVal = round2(Math.max(0, P - editedVal));
  if (other !== "RENT") {
    otherVal = round2(Math.min(otherVal, invoiceRemaining(invoice)[other]));
  }
  next[other] = String(otherVal);
  return next;
}

/** Validation message for a split draft, or null when it can be sent. */
export function splitDraftError(
  invoice: InvoiceAllocationFields,
  amount: number,
  draft: ChargeSplitDraft,
): string | null {
  const P = round2(amount);
  if (!(P > 0)) return "Amount must be greater than 0";
  if (!invoiceHasSplit(invoice)) return null;
  const allowed = new Set(splitChargeTypes(invoice));
  for (const t of CHARGE_TYPES) {
    const raw = draft[t] ?? "";
    if (raw.trim() === "") continue;
    if (!Number.isFinite(parseFloat(raw))) return "Enter a number for each charge";
    if (!allowed.has(t) && parseFloat(raw) > 1e-9) {
      return `Invoice has no ${t === "SECURITY_DEPOSIT" ? "security deposit" : t.toLowerCase()} charge`;
    }
  }
  return validateChargeSplit(P, parseSplitDraft(draft), invoiceRemaining(invoice));
}

/** All five allocated* fields to send with a payment. */
export function splitDraftPayload(
  invoice: InvoiceAllocationFields,
  amount: number,
  draft: ChargeSplitDraft,
): PaymentAllocationFields {
  if (!invoiceHasSplit(invoice)) {
    const c = emptyCharges();
    c.RENT = round2(positive(amount));
    return chargesToPaymentFields(c);
  }
  return chargesToPaymentFields(parseSplitDraft(draft));
}

/** Allocation as entered in a draft (for live breakdown display). */
export function allocationFromDraft(
  invoice: InvoiceAllocationFields,
  amount: number,
  draft: ChargeSplitDraft,
): PaymentAllocation {
  if (!invoiceHasSplit(invoice)) return defaultAllocation(invoice, amount);
  const parsed = parseSplitDraft(draft);
  for (const t of CHARGE_TYPES) parsed[t] = Math.max(0, parsed[t]);
  return buildAllocation(invoice, parsed);
}

/**
 * Split of each payment on the invoice, in the order given (oldest first):
 * stored splits as recorded, legacy payments rent-first.
 */
export function allocatePaymentHistory<T extends PaymentChargeFields & { id: string }>(
  invoice: InvoiceAllocationFields,
  payments: T[],
): Array<T & { allocation: PaymentAllocation }> {
  const charges = invoiceCharges(invoice);
  const splits = allocatePaymentsChronologically(charges, payments);
  let prior = emptyCharges();
  return payments.map((p) => {
    const fromThis = splits.get(p.id) ?? emptyCharges();
    const allocation = buildAllocation(invoice, fromThis, prior);
    prior = sumCharges(prior, fromThis);
    return { ...p, allocation };
  });
}
