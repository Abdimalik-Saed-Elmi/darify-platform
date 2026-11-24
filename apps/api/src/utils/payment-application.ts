/**
 * Payment application: how one payment is spread over what is owed, and the
 * overpayment rules every Module applies to it (Tier 2 M1 and C5). Pure and
 * module-neutral (platform), so any Module may use it.
 *
 * Lifted from PM's `src/services/financial/charges.ts` (brief 8, section D).
 * PM still calls this code: `charges.ts` passes its own rounding (`round2`, on
 * 2-decimal amounts) and tolerance (0.02), so PM's arithmetic is the same
 * expressions it always was. A Module that works in integer minor units
 * (ADR-010) passes `exactMinor` and a tolerance in minor units.
 */

export type Round = (n: number) => number;

/** Integer minor units need no rounding; anything else is a caller bug. */
export const exactMinor: Round = (n) => {
  if (!Number.isInteger(n)) throw new Error(`Amount ${n} is not a whole number of minor units`);
  return n;
};

export type OpenItem<K extends string = string> = { key: K; owed: number };
export type AppliedPart<K extends string = string> = { key: K; amount: number };

/**
 * Fill `items` from `amount`, in the order given: each takes the smaller of
 * what is left and what it owes. Returns every item's take (zero included) and
 * what is left over. `amount` is taken as given: the caller normalises it.
 */
export function applyInOrder<K extends string>(
  amount: number,
  items: readonly OpenItem<K>[],
  round: Round,
): { parts: AppliedPart<K>[]; left: number } {
  const parts: AppliedPart<K>[] = [];
  let left = amount;
  for (const item of items) {
    const take = round(Math.min(left, item.owed));
    parts.push({ key: item.key, amount: take });
    left = round(left - take);
  }
  return { parts, left };
}

/**
 * Tier 2 M1: a payment over what is still owed is refused, unless its money is
 * already taken (a gateway payment being recorded). Within `tolerance` is not
 * over.
 */
export function isOverpaymentRefused(input: {
  amount: number;
  owed: number;
  tolerance: number;
  moneyAlreadyTaken: boolean;
}): boolean {
  return !input.moneyAlreadyTaken && input.amount > input.owed + input.tolerance;
}

export type AppliedTotal<K extends string = string> = { key: K; billed: number; paid: number };

/**
 * Items whose payments paid more than they billed (beyond `tolerance`).
 * `exemptKey` is M1's single exemption: the one item a gateway payment BEING
 * RECORDED may put its excess on (PM: rent). C5: a correction or a report
 * records no money, so it passes no exemption (`overAppliedNoExemption`).
 */
export function overApplied<K extends string>(
  items: readonly AppliedTotal<K>[],
  options: { tolerance: number; exemptKey?: K },
): AppliedTotal<K>[] {
  return items.filter((i) => i.key !== options.exemptKey).filter((i) => i.paid > i.billed + options.tolerance);
}

/** C5: the over-applied check with nothing exempt (corrections, reports, and every levy write). */
export function overAppliedNoExemption<K extends string>(items: readonly AppliedTotal<K>[], tolerance: number): AppliedTotal<K>[] {
  return overApplied(items, { tolerance });
}

// ------------------------------------------------------------ oldest first

/**
 * The application order for a payer's open items (brief 8 D, decided and
 * recorded): the item DUE first is paid first. Ties: the earlier period, then
 * the key, so the order is total and the same on every run.
 */
export const APPLICATION_ORDER = "OLDEST_DUE_FIRST" as const;

export type DatedOpenItem = { key: string; owedMinor: number; dueDate: Date; periodStart?: Date | null };

export function orderOldestFirst<T extends DatedOpenItem>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) =>
      a.dueDate.getTime() - b.dueDate.getTime() ||
      (a.periodStart?.getTime() ?? 0) - (b.periodStart?.getTime() ?? 0) ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
}

export type PaymentFit = "PART" | "EXACT" | "OVER";

export type OldestFirstResult = {
  /** One row per item the payment reached, in application order; `sequence` starts at 1. */
  allocations: { key: string; amountMinor: number; sequence: number }[];
  appliedMinor: number;
  /** What no open item owed: the overpayment. */
  overpaymentMinor: number;
  /** What the open items owed before this payment. */
  owedMinor: number;
  fit: PaymentFit;
};

/**
 * Apply `amountMinor` (integer minor units) to `openItems`, oldest due first.
 * Items owing nothing are skipped. The excess is returned as
 * `overpaymentMinor`; whether it may be accepted is `isOverpaymentRefused`.
 */
export function applyOldestFirst(amountMinor: number, openItems: readonly DatedOpenItem[]): OldestFirstResult {
  exactMinor(amountMinor);
  if (amountMinor <= 0) throw new Error("A payment must be more than zero");
  const ordered = orderOldestFirst(openItems.filter((i) => exactMinor(i.owedMinor) > 0));
  const owedMinor = ordered.reduce((s, i) => s + i.owedMinor, 0);
  const { parts, left } = applyInOrder(
    amountMinor,
    ordered.map((i) => ({ key: i.key, owed: i.owedMinor })),
    exactMinor,
  );
  const allocations = parts.filter((p) => p.amount > 0).map((p, i) => ({ key: p.key, amountMinor: p.amount, sequence: i + 1 }));
  const appliedMinor = amountMinor - left;
  return {
    allocations,
    appliedMinor,
    overpaymentMinor: left,
    owedMinor,
    fit: left > 0 ? "OVER" : appliedMinor === owedMinor ? "EXACT" : "PART",
  };
}
