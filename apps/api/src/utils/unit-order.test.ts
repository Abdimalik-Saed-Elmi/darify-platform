import { describe, expect, it } from "vitest";
import { compareUnitNumbers, sortByUnit } from "./unit-order";

describe("compareUnitNumbers", () => {
  it("orders unit numbers naturally, ground-floor letters first", () => {
    const units = ["201", "G02", "1001", "102", "101", "G01", "301", "99"];
    expect([...units].sort(compareUnitNumbers)).toEqual([
      "G01", "G02", "99", "101", "102", "201", "301", "1001",
    ]);
  });
});

describe("sortByUnit", () => {
  it("sorts by building name, then unit number", () => {
    const rows = [
      { building: "Waberi Residence", unit: "101" },
      { building: "Hodan Heights", unit: "201" },
      { building: "Hodan Heights", unit: "102" },
    ];
    expect(sortByUnit(rows, (r) => r.building, (r) => r.unit).map((r) => `${r.building}/${r.unit}`)).toEqual([
      "Hodan Heights/102",
      "Hodan Heights/201",
      "Waberi Residence/101",
    ]);
  });
});
