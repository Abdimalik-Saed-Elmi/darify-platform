/*
 * Issue #134: a scenario path's `:param` segments are resolved PER ARM, by natural key, because the two
 * databases give the same row different ids. These prove the pure half (path-params.ts) both ways: what a
 * template and its declared params must agree on, and the substitution itself. The impure half - each
 * arm looking its own id up - is proved live by the PUT and DELETE /facilities/:facilityId runs and the
 * param-mongo-id-on-both plant (scripts/p2/write-comparator/evidence-134/).
 */
import { describe, expect, it } from "vitest";
import { fillPath, isRowRef, paramProblems, pathParamNames } from "./path-params";

const facility = { model: "Facility", where: { name: "P2 Sauna" } };

describe("pathParamNames", () => {
  it("names every :segment, in order", () => {
    expect(pathParamNames("/api/v1/admin/facilities/:facilityId")).toEqual(["facilityId"]);
    expect(pathParamNames("/api/v1/admin/buildings/:buildingId/units/:unitId")).toEqual(["buildingId", "unitId"]);
  });
  it("names none in a literal path", () => {
    expect(pathParamNames("/api/v1/admin/facilities")).toEqual([]);
  });
  it("refuses a segment that is only partly a parameter", () => {
    expect(() => pathParamNames("/api/v1/x/a:b")).toThrow(/a:b/);
  });
});

describe("paramProblems", () => {
  it("accepts a template whose every :param is declared and every declaration is used", () => {
    expect(paramProblems("/api/v1/admin/facilities/:facilityId", { facilityId: facility })).toEqual([]);
    expect(paramProblems("/api/v1/admin/facilities", undefined)).toEqual([]);
  });
  it("names a :param with no declaration (it would be sent literally)", () => {
    expect(paramProblems("/api/v1/admin/facilities/:facilityId", undefined)).toEqual([":facilityId has no entry in params"]);
  });
  it("names a declaration the path does not use", () => {
    expect(paramProblems("/api/v1/admin/facilities", { facilityId: facility })).toEqual(["params.facilityId names no :facilityId segment of the path"]);
  });
  it("names a declaration that is not a row reference", () => {
    expect(paramProblems("/f/:facilityId", { facilityId: "64b0c0ffee" as never })).toEqual(["params.facilityId is not { model, where }"]);
    expect(paramProblems("/f/:facilityId", { facilityId: { model: "Facility", where: {} } })).toEqual(["params.facilityId has an empty where: it would match any row"]);
  });
  it("checks a nested reference inside where the same way", () => {
    expect(paramProblems("/f/:facilityId", { facilityId: { model: "Facility", where: { companyId: { model: "Company", where: {} } } } })).toEqual([
      "params.facilityId.where.companyId has an empty where: it would match any row",
    ]);
  });
});

describe("isRowRef", () => {
  it("is a { model, where } object and nothing else", () => {
    expect(isRowRef(facility)).toBe(true);
    expect(isRowRef({ model: "Facility" })).toBe(false);
    expect(isRowRef("Facility")).toBe(false);
    expect(isRowRef(null)).toBe(false);
  });
});

describe("fillPath", () => {
  it("puts each arm's own id into its segment", () => {
    expect(fillPath("/api/v1/admin/facilities/:facilityId", { facilityId: "65a1" })).toBe("/api/v1/admin/facilities/65a1");
    expect(fillPath("/b/:buildingId/units/:unitId", { buildingId: "b1", unitId: "u1" })).toBe("/b/b1/units/u1");
  });
  it("encodes the value, so an id can never add a segment", () => {
    expect(fillPath("/f/:facilityId", { facilityId: "a/b c" })).toBe("/f/a%2Fb%20c");
  });
  it("refuses a segment with no value rather than send it literally", () => {
    expect(() => fillPath("/f/:facilityId", {})).toThrow(/:facilityId/);
  });
  it("leaves a literal path alone", () => {
    expect(fillPath("/api/v1/admin/facilities", {})).toBe("/api/v1/admin/facilities");
  });
});
