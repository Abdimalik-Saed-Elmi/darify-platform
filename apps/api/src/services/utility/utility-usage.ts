/**
 * Usage and money for one Utility Provider over a period: electricity in KW,
 * water in m³ (the provider's unit label), waste as a count of collections.
 * External providers are measured from their Utility Bills; in-house providers
 * from their Utility Charges and the Payments collected against them.
 */
export type UtilityUsageSummary = {
  type: "ELECTRICITY" | "WATER" | "WASTE";
  quantity: number;
  quantityLabel: string;
  billed: number;
  collected: number;
  outstanding: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function summarizeUtilityUsage(input: {
  type: UtilityUsageSummary["type"];
  unitLabel: string;
  bills?: Array<{ unitsUsed: number | null; usageCost: number; status: string }>;
  charges?: Array<{ unitsUsed: number | null; amount: number }>;
  /** In-house only: the utility share of Payments received. */
  collectedFromPayments?: number;
}): UtilityUsageSummary {
  const isWaste = input.type === "WASTE";
  let quantity = 0;
  let billed = 0;
  let collected = 0;

  for (const b of input.bills ?? []) {
    if (b.status === "CANCELLED") continue;
    quantity += isWaste ? 1 : b.unitsUsed ?? 0;
    billed += b.usageCost;
    if (b.status === "PAID") collected += b.usageCost;
  }
  for (const c of input.charges ?? []) {
    if (!(c.amount > 0)) continue; // zero usage is a reading, not a bill
    quantity += isWaste ? 1 : c.unitsUsed ?? 0;
    billed += c.amount;
  }
  collected += input.collectedFromPayments ?? 0;

  return {
    type: input.type,
    quantity: round2(quantity),
    quantityLabel: isWaste ? "collections" : input.unitLabel,
    billed: round2(billed),
    collected: round2(collected),
    outstanding: round2(Math.max(0, billed - collected)),
  };
}

/** One total per utility (electricity, then water, then waste) across providers. */
export function combineUsageByType(rows: UtilityUsageSummary[]): UtilityUsageSummary[] {
  const byType = new Map<UtilityUsageSummary["type"], UtilityUsageSummary>();
  for (const u of rows) {
    const prev = byType.get(u.type);
    byType.set(
      u.type,
      prev
        ? {
            ...prev,
            quantity: round2(prev.quantity + u.quantity),
            billed: round2(prev.billed + u.billed),
            collected: round2(prev.collected + u.collected),
            outstanding: round2(prev.outstanding + u.outstanding),
          }
        : u,
    );
  }
  return (["ELECTRICITY", "WATER", "WASTE"] as const)
    .map((t) => byType.get(t))
    .filter((u): u is UtilityUsageSummary => Boolean(u));
}
