import { describe, expect, it } from "vitest";
import {
  DEFAULT_UNITS_OF_MEASURE,
  mapFreeTextUnit,
  missingDefaultUnits,
  normalizeUnitName,
  unitNameKey,
} from "./units-of-measure-rules";
import { StockRuleError } from "./stock-rules";

const units = DEFAULT_UNITS_OF_MEASURE.map((name, i) => ({ id: `u${i}`, name }));
const idOf = (name: string) => units.find((u) => u.name === name)!.id;

describe("DEFAULT_UNITS_OF_MEASURE", () => {
  it("is the seeded list every Company starts with", () => {
    expect(DEFAULT_UNITS_OF_MEASURE).toEqual([
      "piece",
      "box",
      "pack",
      "kg",
      "gram",
      "litre",
      "metre",
      "bag",
      "roll",
      "set",
    ]);
  });
});

describe("missingDefaultUnits", () => {
  it("lists the seeded names a Company does not have yet (any case)", () => {
    expect(missingDefaultUnits([{ name: "Piece" }, { name: "box" }])).toEqual([
      "pack",
      "kg",
      "gram",
      "litre",
      "metre",
      "bag",
      "roll",
      "set",
    ]);
    expect(missingDefaultUnits(units)).toEqual([]);
  });
});

describe("normalizeUnitName", () => {
  it("trims and collapses spaces", () => {
    expect(normalizeUnitName("  cubic   metre ")).toBe("cubic metre");
  });

  it("refuses an empty or overlong name", () => {
    expect(() => normalizeUnitName("   ")).toThrow(StockRuleError);
    expect(() => normalizeUnitName(undefined)).toThrow("name is required");
    expect(() => normalizeUnitName("x".repeat(41))).toThrow(StockRuleError);
  });

  it("compares names case-insensitively", () => {
    expect(unitNameKey(" Carton ")).toBe("carton");
  });
});

describe("mapFreeTextUnit", () => {
  it.each([
    ["pcs", "piece"],
    ["Pieces", "piece"],
    ["pc", "piece"],
    ["each", "piece"],
    ["Boxes", "box"],
    ["pkt", "pack"],
    ["packet", "pack"],
    ["KGS", "kg"],
    ["kilogram", "kg"],
    ["g", "gram"],
    ["grams", "gram"],
    ["liter", "litre"],
    ["Ltr", "litre"],
    ["l", "litre"],
    ["meters", "metre"],
    ["m", "metre"],
    ["bags", "bag"],
    ["rolls", "roll"],
    ["Set", "set"],
  ])("maps %s to the seeded %s", (text, name) => {
    expect(mapFreeTextUnit(text, units)).toEqual({ unitId: idOf(name) });
  });

  it("matches a Company's own unit by name", () => {
    expect(mapFreeTextUnit("Carton", [...units, { id: "c1", name: "carton" }])).toEqual({
      unitId: "c1",
    });
  });

  it("asks to create a unit for an unknown text", () => {
    expect(mapFreeTextUnit("  Crate ", units)).toEqual({ createName: "crate" });
  });

  it("falls back to piece for an empty text", () => {
    expect(mapFreeTextUnit("  ", units)).toEqual({ unitId: idOf("piece") });
  });

  it("asks to create the canonical name when an alias's unit is missing", () => {
    expect(mapFreeTextUnit("pcs", [])).toEqual({ createName: "piece" });
  });
});
