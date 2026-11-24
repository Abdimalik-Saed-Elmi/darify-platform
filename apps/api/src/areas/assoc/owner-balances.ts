/**
 * The owners' register as at a date, from the association's source documents
 * only (Levy, LevyPayment, LevyAllocation). Pure, integer minor units (ADR-010).
 *
 * Used by the owner statement and by the three-way reconciliation, which
 * compares it with the books. It shares no code with any posting.
 *
 * Dating (the interface C and D post against, so books and documents agree):
 * - a Levy counts from its `periodStart` (C posts Dr LEVIES_RECEIVABLE / Cr FUND on that date);
 * - a LevyPayment counts from `paidAt` (D posts Dr bank / Cr receivable / Cr owner credit on that date);
 * - a LevyAllocation counts once both its payment and its levy count, i.e. from
 *   max(paidAt, levy periodStart): a credit applied to a later levy moves from
 *   OWNER_CREDIT to the levy on the levy's date.
 *
 * brief 9 AS (A2 E-1, E-6), the dating of a cancellation and a correction, as D posts them:
 * - a CANCELLED payment (and every allocation of it) stops counting at `cancelledAt`: D reverses
 *   its cash and its journal entry at that instant, and keeps the rows;
 * - a correction's replacement (`replacesLevyPaymentId`) counts from max(paidAt, the replaced
 *   payment's cancelledAt): D posts it no earlier than the reversal of the payment it replaces, so
 *   the two never count at once and no levy is paid twice in between.
 */

export type RegisterLevy = { id: string; personId: string; levyNumber: string; amountMinor: number; periodStart: Date; dueDate: Date };
export type RegisterPayment = {
  id: string;
  personId: string;
  amountMinor: number;
  receiptNumber: string;
  paidAt: Date;
  /** brief 9 AS (E-1): set when the payment was cancelled. Absent on a caller that never cancels. */
  cancelledAt?: Date | null;
  /** brief 9 AS (E-6): the payment a correction's replacement replaces. */
  replacesLevyPaymentId?: string | null;
};
export type RegisterAllocation = { id: string; levyPaymentId: string; levyId: string; amountMinor: number; sequence: number };

export type OwnerRegisterRow = {
  personId: string;
  leviedMinor: number;
  paidMinor: number;
  /** Payments applied to levies. */
  appliedMinor: number;
  /** Levies less what was applied to them. */
  arrearsMinor: number;
  /** Payments not (yet) applied to a levy: a liability to the owner. */
  creditMinor: number;
  /** arrearsMinor - creditMinor = leviedMinor - paidMinor (positive: the owner owes). */
  balanceMinor: number;
};

export type OwnerRegister = {
  owners: OwnerRegisterRow[];
  totals: Omit<OwnerRegisterRow, "personId">;
};

const at = (d: Date) => d.getTime();

/** brief 9 AS (E-6): when a payment starts to count. */
export function paymentCountsFrom(p: RegisterPayment, byId: ReadonlyMap<string, RegisterPayment>): Date {
  const replaced = p.replacesLevyPaymentId ? byId.get(p.replacesLevyPaymentId) : undefined;
  const after = replaced?.cancelledAt;
  return after && at(after) > at(p.paidAt) ? after : p.paidAt;
}

/** brief 9 AS (E-1, E-6): does the payment count as at `asOf`? From paymentCountsFrom until its cancellation (exclusive). */
export function paymentCountsAt(p: RegisterPayment, asOf: Date, byId: ReadonlyMap<string, RegisterPayment>): boolean {
  if (at(paymentCountsFrom(p, byId)) > at(asOf)) return false;
  return !(p.cancelledAt && at(p.cancelledAt) <= at(asOf));
}

/** Allocations that count by `asOf` (both their payment and their levy count). */
export function allocationsAsOf(
  levies: readonly RegisterLevy[],
  payments: readonly RegisterPayment[],
  allocations: readonly RegisterAllocation[],
  asOf: Date,
): RegisterAllocation[] {
  const levyIn = new Map(levies.filter((l) => at(l.periodStart) <= at(asOf)).map((l) => [l.id, l]));
  const byId = new Map(payments.map((p) => [p.id, p]));
  const payIn = new Map(payments.filter((p) => paymentCountsAt(p, asOf, byId)).map((p) => [p.id, p]));
  return allocations.filter((a) => levyIn.has(a.levyId) && payIn.has(a.levyPaymentId));
}

export function ownerRegisterAsOf(
  levies: readonly RegisterLevy[],
  payments: readonly RegisterPayment[],
  allocations: readonly RegisterAllocation[],
  asOf: Date,
): OwnerRegister {
  const rows = new Map<string, OwnerRegisterRow>();
  const row = (personId: string) => {
    let r = rows.get(personId);
    if (!r) {
      r = { personId, leviedMinor: 0, paidMinor: 0, appliedMinor: 0, arrearsMinor: 0, creditMinor: 0, balanceMinor: 0 };
      rows.set(personId, r);
    }
    return r;
  };
  const levyById = new Map(levies.map((l) => [l.id, l]));
  const paymentById = new Map(payments.map((p) => [p.id, p]));
  for (const l of levies) if (at(l.periodStart) <= at(asOf)) row(l.personId).leviedMinor += l.amountMinor;
  for (const p of payments) if (paymentCountsAt(p, asOf, paymentById)) row(p.personId).paidMinor += p.amountMinor;
  for (const a of allocationsAsOf(levies, payments, allocations, asOf)) {
    // Attributed to the payer: an allocation to another owner's levy is a defect the
    // reconciliation shows (that owner's arrears and this one's credit both move).
    row(paymentById.get(a.levyPaymentId)!.personId).appliedMinor += a.amountMinor;
    const levyOwner = row(levyById.get(a.levyId)!.personId);
    levyOwner.arrearsMinor -= a.amountMinor;
  }
  const totals = { leviedMinor: 0, paidMinor: 0, appliedMinor: 0, arrearsMinor: 0, creditMinor: 0, balanceMinor: 0 };
  const owners = [...rows.values()]
    .map((r) => {
      const arrearsMinor = r.leviedMinor + r.arrearsMinor;
      const creditMinor = r.paidMinor - r.appliedMinor;
      return { ...r, arrearsMinor, creditMinor, balanceMinor: arrearsMinor - creditMinor };
    })
    .sort((a, b) => a.personId.localeCompare(b.personId));
  for (const o of owners) {
    totals.leviedMinor += o.leviedMinor;
    totals.paidMinor += o.paidMinor;
    totals.appliedMinor += o.appliedMinor;
    totals.arrearsMinor += o.arrearsMinor;
    totals.creditMinor += o.creditMinor;
    totals.balanceMinor += o.balanceMinor;
  }
  return { owners, totals };
}

/**
 * brief 9 AS (A2 E-6): what was applied to levies beyond their amount, as at `asOf`. Always 0 when
 * the documents are right; the reconciliation fails OVER_APPLIED on anything else.
 */
export function overAppliedAsOf(
  levies: readonly RegisterLevy[],
  payments: readonly RegisterPayment[],
  allocations: readonly RegisterAllocation[],
  asOf: Date,
): { totalMinor: number; levies: { levyId: string; levyNumber: string; overMinor: number }[] } {
  const paid = new Map<string, number>();
  for (const a of allocationsAsOf(levies, payments, allocations, asOf)) paid.set(a.levyId, (paid.get(a.levyId) ?? 0) + a.amountMinor);
  const over = levies
    .map((l) => ({ levyId: l.id, levyNumber: l.levyNumber, overMinor: (paid.get(l.id) ?? 0) - l.amountMinor }))
    .filter((x) => x.overMinor > 0);
  return { totalMinor: over.reduce((s, x) => s + x.overMinor, 0), levies: over };
}

/** What is still open on each levy by `asOf` (amount less allocations that count), oldest first. */
export function openLeviesAsOf(
  levies: readonly RegisterLevy[],
  payments: readonly RegisterPayment[],
  allocations: readonly RegisterAllocation[],
  asOf: Date,
): (RegisterLevy & { paidMinor: number; outstandingMinor: number })[] {
  const paid = new Map<string, number>();
  for (const a of allocationsAsOf(levies, payments, allocations, asOf)) paid.set(a.levyId, (paid.get(a.levyId) ?? 0) + a.amountMinor);
  return levies
    .filter((l) => at(l.periodStart) <= at(asOf))
    .map((l) => ({ ...l, paidMinor: paid.get(l.id) ?? 0, outstandingMinor: l.amountMinor - (paid.get(l.id) ?? 0) }))
    .filter((l) => l.outstandingMinor !== 0)
    .sort((a, b) => at(a.dueDate) - at(b.dueDate) || at(a.periodStart) - at(b.periodStart) || a.levyNumber.localeCompare(b.levyNumber));
}
