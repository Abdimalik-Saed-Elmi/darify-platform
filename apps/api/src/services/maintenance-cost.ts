/**
 * A Maintenance Request's full cost: Expenses incurred for it plus Supplies
 * used on it. A Supply usage costs what its Stock Batch draws cost (ADR-0003);
 * usages recorded before batches fall back to the unit cost typed then.
 */
export type MaintenanceCostSummary = {
  expensesTotal: number;
  suppliesTotal: number;
  total: number;
  /** Supply usage lines with no (or only part of their) cost known, so the total is a lower bound. */
  uncostedSupplyCount: number;
};

export type SupplyUsageDraw = { quantity: number; costPerUnit: number; costMissing: boolean };

export type SupplyUsageCostInput = {
  quantityUsed: number;
  /** Legacy typed cost per unit (usages from before Stock Batches). */
  unitCost: number | null;
  /** The usage's StockBatchDraws (sourceType SUPPLY_USAGE). */
  draws?: SupplyUsageDraw[];
};

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * What one Supply usage cost: the sum of its batch draws, or the legacy typed
 * unit cost × quantity when it has no draws. `cost` is null when unknown;
 * `costMissing` when some of it came from a batch whose cost is not set yet.
 */
export function costSupplyUsage(usage: SupplyUsageCostInput): {
  cost: number | null;
  costMissing: boolean;
} {
  const draws = usage.draws ?? [];
  if (draws.length > 0) {
    let cost = 0;
    let costMissing = false;
    for (const d of draws) {
      if (d.costMissing) costMissing = true;
      else cost += round(d.quantity * d.costPerUnit);
    }
    return { cost: round(cost), costMissing };
  }
  if (usage.unitCost != null) {
    return { cost: round(usage.quantityUsed * usage.unitCost), costMissing: false };
  }
  return { cost: null, costMissing: true };
}

export function summarizeMaintenanceCost(input: {
  expenses: { amount: number }[];
  supplies: SupplyUsageCostInput[];
}): MaintenanceCostSummary {
  const expensesTotal = round(input.expenses.reduce((s, e) => s + e.amount, 0));
  let suppliesTotal = 0;
  let uncostedSupplyCount = 0;
  for (const usage of input.supplies) {
    const { cost, costMissing } = costSupplyUsage(usage);
    if (costMissing) uncostedSupplyCount += 1;
    if (cost != null) suppliesTotal += cost;
  }
  suppliesTotal = round(suppliesTotal);
  return {
    expensesTotal,
    suppliesTotal,
    total: round(expensesTotal + suppliesTotal),
    uncostedSupplyCount,
  };
}
