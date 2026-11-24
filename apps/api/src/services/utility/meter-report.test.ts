import { describe, expect, it } from "vitest";
import { buildMeterReport, unitCategory } from "./meter-report";

describe("unitCategory", () => {
  it("calls shops and commercial units Shop, everything else Apartment", () => {
    expect(unitCategory({ unitType: "Shop", usagePurpose: null })).toBe("Shop");
    expect(unitCategory({ unitType: "2 Bedroom Apartment", usagePurpose: "Commercial" })).toBe("Shop");
    expect(unitCategory({ unitType: "3 Bedroom Apartment", usagePurpose: "Residential" })).toBe("Apartment");
  });
});

describe("buildMeterReport", () => {
  const units = [
    { unitId: "u201", unitNumber: "201", buildingName: "Hodan Heights", category: "Apartment", meterSerial: "EM-201" },
    { unitId: "u101", unitNumber: "101", buildingName: "Hodan Heights", category: "Apartment", meterSerial: null },
    { unitId: "uG01", unitNumber: "G01", buildingName: "Hodan Heights", category: "Shop", meterSerial: "EM-G01" },
  ];

  it("lists every unit in unit order, filling rows that have a reading", () => {
    const report = buildMeterReport({
      monthLabel: "Sep-2026",
      units,
      charges: [
        {
          unitId: "u101",
          readingDate: new Date("2026-09-28T00:00:00Z"),
          meterSerial: "EM-101",
          previousReading: 1200,
          currentReading: 1350,
          unitsUsed: 150,
          ratePerUnit: 0.35,
          amount: 52.5,
          tenantName: "Hodan Abdi Farah",
        },
      ],
    });
    expect(report.rows.map((r) => r.unitNumber)).toEqual(["G01", "101", "201"]);
    expect(report.rows[1]).toMatchObject({
      month: "Sep-2026",
      category: "Apartment",
      meterSerial: "EM-101",
      previousReading: 1200,
      currentReading: 1350,
      consumption: 150,
      tariff: 0.35,
      charge: 52.5,
    });
    expect(report.rows[2]).toMatchObject({ meterSerial: "EM-201", consumption: null, charge: null });
    expect(report.totals).toEqual({ consumption: 150, charge: 52.5, readUnits: 1, totalUnits: 3 });
  });
});
