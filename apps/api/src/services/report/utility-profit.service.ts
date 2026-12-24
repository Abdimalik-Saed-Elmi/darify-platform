import prisma from "@/lib/prisma";
import { companyTimeZone } from "@/platform/company-time-zone";
import { businessCalendarMonthKey } from "@/utils/business-timezone";
import { buildUtilityProfitRows, periodMonth, type ProfitBill, type ProfitCharge } from "./utility-profit-rules";

/** Utility profit report: see utility-profit-rules.ts. */
export async function getUtilityProfitReport(input: {
  companyId: string;
  from: Date;
  to: Date;
  /** The one Building asked for, or a manager's Buildings; not given, the whole Company. */
  buildingIds?: string[];
  utilityType?: "ELECTRICITY" | "WATER" | "WASTE";
}) {
  const { companyId } = input;
  // Fetch a little wider than the range, then keep periods whose month is in range.
  const wideFrom = new Date(input.from.getTime() - 45 * 86_400_000);
  const wideTo = new Date(input.to.getTime() + 45 * 86_400_000);
  const tz = await companyTimeZone(prisma, companyId);
  const fromKey = businessCalendarMonthKey(input.from, tz);
  const toKey = businessCalendarMonthKey(input.to, tz);
  const inRange = (month: string) => month >= fromKey && month <= toKey;

  const [providers, bills, charges] = await Promise.all([
    prisma.utilityCompany.findMany({
      where: { parentCompanyId: companyId, isDeleted: false, isOwnCompanyUtility: true },
      select: { type: true, unitLabel: true },
    }),
    prisma.bulkUtilityBill.findMany({
      where: {
        companyId,
        status: { not: "CANCELLED" },
        periodStart: { gte: wideFrom, lte: wideTo },
        ...(input.buildingIds ? { buildingId: { in: input.buildingIds } } : {}),
        ...(input.utilityType ? { utilityType: input.utilityType } : {}),
      },
      select: { buildingId: true, utilityType: true, periodStart: true, periodEnd: true, usage: true, totalAmount: true },
    }),
    prisma.utilityCharge.findMany({
      where: {
        companyId,
        isDeleted: false,
        invoiceId: { not: null },
        periodStart: { gte: wideFrom, lte: wideTo },
        ...(input.utilityType ? { type: input.utilityType } : {}),
      },
      select: {
        type: true,
        unitId: true,
        invoiceId: true,
        periodStart: true,
        periodEnd: true,
        unitsUsed: true,
        amount: true,
      },
    }),
  ]);

  const invoiceIds = [...new Set(charges.map((c) => c.invoiceId!).filter(Boolean))];
  const unitIds = [...new Set(charges.map((c) => c.unitId))];
  const [liveInvoices, units] = await Promise.all([
    invoiceIds.length
      ? prisma.invoice.findMany({
          where: { id: { in: invoiceIds }, companyId, isDeleted: false, status: { not: "CANCELLED" } },
          select: { id: true },
        })
      : [],
    unitIds.length
      ? prisma.unit.findMany({ where: { id: { in: unitIds } }, select: { id: true, buildingId: true } })
      : [],
  ]);
  const live = new Set<string>(liveInvoices.map((i: { id: string }) => i.id));
  const buildingOfUnit = new Map<string, string | null>(
    units.map((u: { id: string; buildingId: string | null }) => [u.id, u.buildingId] as [string, string | null]),
  );

  const profitBills: ProfitBill[] = bills
    .map((b) => ({
      buildingId: b.buildingId,
      month: periodMonth(b.periodStart, b.periodEnd, tz),
      utilityType: b.utilityType,
      usage: b.usage,
      totalAmount: b.totalAmount,
    }))
    .filter((b) => inRange(b.month));
  const profitCharges: ProfitCharge[] = [];
  for (const c of charges) {
    if (!c.invoiceId || !live.has(c.invoiceId)) continue;
    const buildingId = buildingOfUnit.get(c.unitId);
    if (!buildingId) continue;
    if (input.buildingIds && !input.buildingIds.includes(buildingId)) continue;
    const month = periodMonth(c.periodStart, c.periodEnd, tz);
    if (!inRange(month)) continue;
    profitCharges.push({ buildingId, month, utilityType: c.type, unitsUsed: c.unitsUsed, amount: c.amount });
  }

  const buildingIds = [...new Set([...profitBills, ...profitCharges].map((r) => r.buildingId))];
  const buildings = buildingIds.length
    ? await prisma.building.findMany({ where: { id: { in: buildingIds } }, select: { id: true, name: true } })
    : [];
  const unitLabels: Partial<Record<string, string>> = {};
  for (const p of providers) if (p.unitLabel && !unitLabels[p.type]) unitLabels[p.type] = p.unitLabel;

  return {
    ...buildUtilityProfitRows({
      bills: profitBills,
      charges: profitCharges,
      buildingNames: new Map(buildings.map((b) => [b.id, b.name])),
      unitLabels,
    }),
    range: { fromMonth: fromKey, toMonth: toKey },
  };
}
