/**
 * In-house Utility Charges: pricing from Meter Readings and where a charge lands.
 *
 * A charge is always invoiced straight away: on the Invoice for its period while
 * that Invoice has nothing paid on it, otherwise on a new utility-only Invoice
 * (also when the period has no Invoice yet, and for owner-occupier leases,
 * which have no rent Invoices).
 */

export type UtilityChargeType = "WATER" | "ELECTRICITY" | "WASTE";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export type PricedUtilityCharge = {
  previousReading: number | null;
  currentReading: number | null;
  unitsUsed: number | null;
  ratePerUnit: number | null;
  amount: number;
};

export function priceUtilityCharge(input: {
  type: UtilityChargeType;
  previousReading?: number | null;
  currentReading?: number | null;
  ratePerUnit?: number | null;
  fixedAmount?: number | null;
}): PricedUtilityCharge {
  if (input.type === "WASTE") {
    const fee = input.fixedAmount ?? 0;
    if (!(fee > 0)) throw new Error("Set the waste fee before charging waste");
    return {
      previousReading: null,
      currentReading: null,
      unitsUsed: null,
      ratePerUnit: null,
      amount: round2(fee),
    };
  }

  const rate = input.ratePerUnit ?? 0;
  if (!(rate > 0)) throw new Error(`Set the ${input.type.toLowerCase()} rate before recording readings`);
  const previous = input.previousReading ?? 0;
  const current = input.currentReading;
  if (current == null || !Number.isFinite(current)) {
    throw new Error("Current reading is required");
  }
  if (current < previous) {
    throw new Error(
      `Current reading (${current}) is lower than the previous reading (${previous})`,
    );
  }
  const unitsUsed = round2(current - previous);
  return {
    previousReading: previous,
    currentReading: current,
    unitsUsed,
    ratePerUnit: rate,
    amount: round2(unitsUsed * rate),
  };
}

export type PlacementInvoice = {
  id: string;
  periodStartDate: Date;
  periodEndDate: Date;
  paidAmount: number;
  status: string;
};

export type UtilityChargePlacement =
  | { kind: "ATTACH"; invoiceId: string }
  | { kind: "UTILITY_ONLY" };

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function placeUtilityCharge(input: {
  leaseRent: number;
  chargePeriodEnd: Date;
  invoices: PlacementInvoice[];
}): UtilityChargePlacement {
  if (!(input.leaseRent > 0)) return { kind: "UTILITY_ONLY" };

  const end = dayKey(input.chargePeriodEnd);
  const covering = input.invoices.find(
    (inv) =>
      inv.status !== "CANCELLED" &&
      dayKey(inv.periodStartDate) <= end &&
      end <= dayKey(inv.periodEndDate),
  );
  if (!covering) return { kind: "UTILITY_ONLY" };
  if (covering.paidAmount <= 0 && (covering.status === "PENDING" || covering.status === "OVERDUE")) {
    return { kind: "ATTACH", invoiceId: covering.id };
  }
  return { kind: "UTILITY_ONLY" };
}

/** New utility columns, total and balance of an Invoice after adding charges. */
export function addChargesToInvoice(
  invoice: {
    waterAmount: number | null;
    electricityAmount: number | null;
    wasteAmount: number | null;
    totalAmount: number;
    paidAmount: number;
  },
  charges: Array<{ type: UtilityChargeType; amount: number }>,
) {
  let water = invoice.waterAmount ?? 0;
  let electricity = invoice.electricityAmount ?? 0;
  let waste = invoice.wasteAmount ?? 0;
  let added = 0;
  for (const c of charges) {
    if (c.type === "WATER") water += c.amount;
    else if (c.type === "ELECTRICITY") electricity += c.amount;
    else waste += c.amount;
    added += c.amount;
  }
  const totalAmount = round2(invoice.totalAmount + added);
  return {
    waterAmount: water > 0 ? round2(water) : null,
    electricityAmount: electricity > 0 ? round2(electricity) : null,
    wasteAmount: waste > 0 ? round2(waste) : null,
    totalAmount,
    balance: round2(Math.max(0, totalAmount - invoice.paidAmount)),
  };
}

/** Which Billing Period generated Utility Charges cover, relative to the rent period. */
export type UtilitiesPeriodMode = "PREVIOUS_MONTH" | "SAME_AS_RENT";

/**
 * Billing Period of the Utility Charges billed alongside a rent period: the
 * calendar month before the rent period starts (default — meters are read
 * after the month is used), or the rent period itself.
 */
export function utilitiesPeriodForRent(
  rent: { periodStart: Date; periodEnd: Date },
  mode: UtilitiesPeriodMode = "PREVIOUS_MONTH",
): { periodStart: Date; periodEnd: Date } {
  if (mode === "SAME_AS_RENT") {
    return { periodStart: rent.periodStart, periodEnd: rent.periodEnd };
  }
  const y = rent.periodStart.getFullYear();
  const m = rent.periodStart.getMonth();
  return {
    periodStart: new Date(y, m - 1, 1, 0, 0, 0, 0),
    // Day 0 of the rent month = last day of the previous month.
    periodEnd: new Date(y, m, 0, 0, 0, 0, 0),
  };
}
