import { describe, expect, it } from "vitest";
import { compareUnitPlaces, NO_PLACE, sortByUnitPlace, unitBuildingId, unitPlaceKey, unitPlaceName, unitPlaceNamer } from "./unit-place";
import { sortByUnit } from "./unit-order";

const withBuilding = { buildingId: "b1", building: { id: "b1", name: "Hamar Tower" }, propertyId: "p1" };
const plot = { buildingId: null, building: null, propertyId: "p2" };
const plotNamed = { ...plot, property: { name: "Jubba Plots" } };
const nowhere = { buildingId: null, building: null, propertyId: null };

describe("unit-place (round 10 H1): a Unit with no Building", () => {
  it("is named by its Building, otherwise its Property, otherwise a dash", () => {
    expect(unitPlaceName(withBuilding)).toBe("Hamar Tower");
    expect(unitPlaceName(plotNamed)).toBe("Jubba Plots");
    expect(unitPlaceName(plot)).toBe(NO_PLACE);
    expect(unitPlaceName(nowhere)).toBe(NO_PLACE);
    expect(unitPlaceName(null)).toBe(NO_PLACE);
  });

  it("has a null Building id and a Property grouping key", () => {
    expect(unitBuildingId(withBuilding)).toBe("b1");
    expect(unitBuildingId({ buildingId: "b9" })).toBe("b9");
    expect(unitBuildingId(plot)).toBeNull();
    expect(unitPlaceKey(withBuilding)).toBe("b1");
    expect(unitPlaceKey(plot)).toBe("property:p2");
    expect(unitPlaceKey(nowhere)).toBe("none");
  });

  it("sorts after every Building, then by Property, then by unit number", () => {
    const rows = [
      { u: { ...nowhere }, n: "3" },
      { u: { ...plotNamed }, n: "2" },
      { u: { building: { id: "b2", name: "Zeila Court" } }, n: "1" },
      { u: { ...plotNamed }, n: "1" },
      { u: withBuilding, n: "10" },
      { u: withBuilding, n: "2" },
    ];
    expect(sortByUnitPlace(rows, (r) => r.u, (r) => r.n).map((r) => `${unitPlaceName(r.u)}/${r.n}`)).toEqual([
      "Hamar Tower/2",
      "Hamar Tower/10",
      "Zeila Court/1",
      "Jubba Plots/1",
      "Jubba Plots/2",
      "—/3",
    ]);
    expect(compareUnitPlaces(withBuilding, plot)).toBeLessThan(0);
    expect(compareUnitPlaces(plot, withBuilding)).toBeGreaterThan(0);
  });

  it("sortByUnit puts a null Building last, and keeps named Buildings in collator order", () => {
    const rows = [{ b: null, n: "1" }, { b: "B", n: "1" }, { b: "a", n: "2" }, { b: "a", n: "1" }];
    expect(sortByUnit(rows, (r) => r.b, (r) => r.n).map((r) => `${r.b}/${r.n}`)).toEqual(["a/1", "a/2", "B/1", "null/1"]);
  });

  it("reads Property names only for Units with no Building, in one query", async () => {
    const calls: unknown[] = [];
    const db = {
      property: {
        findMany: async (args: unknown) => {
          calls.push(args);
          return [{ id: "p2", name: "Jubba Plots" }];
        },
      },
    } as unknown as Parameters<typeof unitPlaceNamer>[0];

    const noneNeeded = await unitPlaceNamer(db, [withBuilding, withBuilding]);
    expect(calls).toEqual([]);
    expect(noneNeeded(withBuilding)).toBe("Hamar Tower");

    const place = await unitPlaceNamer(db, [withBuilding, plot, plot, nowhere, null]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ where: { id: { in: ["p2"] } }, select: { id: true, name: true } });
    expect(place(plot)).toBe("Jubba Plots");
    expect(place(withBuilding)).toBe("Hamar Tower");
    expect(place(nowhere)).toBe(NO_PLACE);
    expect(place(null)).toBe(NO_PLACE);
  });
});
