import { sortByUnit } from "@/utils/unit-order";

/**
 * Monthly Meter Reading report (electricity or water): one row per Unit in
 * unit order; Units with no reading that month keep an empty row, so the same
 * sheet works for going round and reading the meters.
 */
export type MeterReportRow = {
  month: string;
  category: string;
  buildingName: string;
  unitNumber: string;
  tenantName: string | null;
  meterSerial: string | null;
  readingDate: string | null;
  previousReading: number | null;
  currentReading: number | null;
  consumption: number | null;
  tariff: number | null;
  charge: number | null;
};

export function unitCategory(unit: { unitType: string | null; usagePurpose: string | null }): string {
  const text = `${unit.unitType ?? ""} ${unit.usagePurpose ?? ""}`.toLowerCase();
  return /shop|commercial|office|store/.test(text) ? "Shop" : "Apartment";
}

export function buildMeterReport(input: {
  monthLabel: string;
  units: Array<{
    unitId: string;
    unitNumber: string;
    buildingName: string;
    category: string;
    meterSerial: string | null;
  }>;
  charges: Array<{
    unitId: string;
    readingDate: Date | null;
    meterSerial: string | null;
    previousReading: number | null;
    currentReading: number | null;
    unitsUsed: number | null;
    ratePerUnit: number | null;
    amount: number;
    tenantName: string | null;
  }>;
}) {
  const byUnit = new Map(input.charges.map((c) => [c.unitId, c]));
  let consumption = 0;
  let charge = 0;
  let readUnits = 0;

  const rows: MeterReportRow[] = sortByUnit(input.units, (u) => u.buildingName, (u) => u.unitNumber).map(
    (u) => {
      const c = byUnit.get(u.unitId);
      if (c) {
        readUnits++;
        consumption += c.unitsUsed ?? 0;
        charge += c.amount;
      }
      return {
        month: input.monthLabel,
        category: u.category,
        buildingName: u.buildingName,
        unitNumber: u.unitNumber,
        tenantName: c?.tenantName ?? null,
        meterSerial: c?.meterSerial ?? u.meterSerial,
        readingDate: c?.readingDate ? c.readingDate.toISOString() : null,
        previousReading: c?.previousReading ?? null,
        currentReading: c?.currentReading ?? null,
        consumption: c ? c.unitsUsed ?? 0 : null,
        tariff: c?.ratePerUnit ?? null,
        charge: c ? c.amount : null,
      };
    },
  );

  return {
    rows,
    totals: {
      consumption: Math.round(consumption * 100) / 100,
      charge: Math.round(charge * 100) / 100,
      readUnits,
      totalUnits: rows.length,
    },
  };
}
