/**
 * Utility profit report rows (pure, no Prisma). Per Building, month and utility:
 *
 *   bought   Σ Bulk Utility Bill usage (main meter)          — metered only
 *   billed   Σ Utility Charge usage on Invoices to Tenants   — metered only
 *   lost     bought − billed, and as a % of bought           — metered only
 *   cost     Σ Bulk Utility Bill totals
 *   income   Σ Utility Charge amounts
 *   profit   income − cost
 *
 * Waste has no meter: its rows show cost, income and profit only.
 */
import { roundMoney } from "@/services/books/journal-rules";
import { businessCalendarMonthKey } from "@/utils/business-timezone";

/**
 * The month a Bulk Utility Bill or Utility Charge period belongs to: the month
 * its middle falls in (the Company's zone, Brief 15 A), so a bill for 1–30 Sep and charges
 * for 1–30 Sep line up however their times were stored.
 */
export function periodMonth(start: Date, end: Date | null | undefined, timeZone: string): string {
  const mid = end ? (start.getTime() + end.getTime()) / 2 : start.getTime() + 12 * 3_600_000;
  return businessCalendarMonthKey(new Date(mid), timeZone);
}

export type ProfitBill = {
  buildingId: string;
  month: string;
  utilityType: string;
  usage: number | null;
  totalAmount: number;
};

export type ProfitCharge = {
  buildingId: string;
  month: string;
  utilityType: string;
  unitsUsed: number | null;
  amount: number;
};

export type UtilityProfitRow = {
  buildingId: string;
  buildingName: string;
  month: string;
  utilityType: string;
  metered: boolean;
  unitLabel: string | null;
  bought: number | null;
  billed: number | null;
  lost: number | null;
  lostPct: number | null;
  cost: number;
  income: number;
  profit: number;
  billCount: number;
  chargeCount: number;
};

export type UtilityProfitTotals = { cost: number; income: number; profit: number };

const TYPE_ORDER: Record<string, number> = { ELECTRICITY: 0, WATER: 1, WASTE: 2 };
const qty = (n: number) => Math.round(n * 1000) / 1000;

export function buildUtilityProfitRows(input: {
  bills: ProfitBill[];
  charges: ProfitCharge[];
  buildingNames?: Map<string, string> | Record<string, string>;
  unitLabels?: Partial<Record<string, string>>;
}): { rows: UtilityProfitRow[]; totals: UtilityProfitTotals } {
  const names =
    input.buildingNames instanceof Map ? input.buildingNames : new Map(Object.entries(input.buildingNames ?? {}));
  type Acc = { bought: number; billed: number; cost: number; income: number; bills: number; charges: number };
  const acc = new Map<string, Acc & { buildingId: string; month: string; utilityType: string }>();
  const slot = (buildingId: string, month: string, utilityType: string) => {
    const key = `${buildingId}|${month}|${utilityType}`;
    let a = acc.get(key);
    if (!a) {
      a = { buildingId, month, utilityType, bought: 0, billed: 0, cost: 0, income: 0, bills: 0, charges: 0 };
      acc.set(key, a);
    }
    return a;
  };
  for (const b of input.bills) {
    const a = slot(b.buildingId, b.month, b.utilityType);
    a.bought += b.usage ?? 0;
    a.cost += b.totalAmount;
    a.bills += 1;
  }
  for (const c of input.charges) {
    const a = slot(c.buildingId, c.month, c.utilityType);
    a.billed += c.unitsUsed ?? 0;
    a.income += c.amount;
    a.charges += 1;
  }

  const rows: UtilityProfitRow[] = [...acc.values()].map((a) => {
    const metered = a.utilityType !== "WASTE";
    const cost = roundMoney(a.cost);
    const income = roundMoney(a.income);
    const bought = metered ? qty(a.bought) : null;
    const billed = metered ? qty(a.billed) : null;
    const lost = metered ? qty(a.bought - a.billed) : null;
    const lostPct =
      metered && a.bills > 0 && a.bought > 0 ? Math.round(((a.bought - a.billed) / a.bought) * 10000) / 100 : null;
    return {
      buildingId: a.buildingId,
      buildingName: names.get(a.buildingId) ?? "Unknown Building",
      month: a.month,
      utilityType: a.utilityType,
      metered,
      unitLabel: metered ? (input.unitLabels?.[a.utilityType] ?? null) : null,
      bought,
      billed,
      // With no bill for the month nothing was bought on record, so nothing can be called lost.
      lost: metered && a.bills > 0 ? lost : null,
      lostPct,
      cost,
      income,
      profit: roundMoney(income - cost),
      billCount: a.bills,
      chargeCount: a.charges,
    };
  });

  rows.sort(
    (x, y) =>
      y.month.localeCompare(x.month) ||
      x.buildingName.localeCompare(y.buildingName) ||
      (TYPE_ORDER[x.utilityType] ?? 9) - (TYPE_ORDER[y.utilityType] ?? 9),
  );
  const totals = rows.reduce(
    (t, r) => ({ cost: t.cost + r.cost, income: t.income + r.income, profit: t.profit + r.profit }),
    { cost: 0, income: 0, profit: 0 },
  );
  return {
    rows,
    totals: { cost: roundMoney(totals.cost), income: roundMoney(totals.income), profit: roundMoney(totals.profit) },
  };
}
