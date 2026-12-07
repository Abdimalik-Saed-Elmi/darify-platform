/*
 * Issue #134: a scenario path's `:param` segments are resolved PER ARM, by natural key, because the two
 * databases give the same row different ids. These prove the pure half (path-params.ts) both ways: what a
 * template and its declared params must agree on, and the substitution itself. The impure half - each
 * arm looking its own id up - is proved live by the PUT and DELETE /facilities/:facilityId runs and the
 * param-mongo-id-on-both plant (scripts/p2/write-comparator/evidence-134/).
 */
import { describe, expect, it } from "vitest";
import { fillPath, isRowRef, paramProblems, pathParamNames, rowCountRefusal } from "./path-params";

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

describe("paramProblems refuses a non-scalar where value (#104, the #135 review: Mongo operator injection)", () => {
  // run.ts hands a where value to MongoDB's find() as it stands: { $ne: null } there is an OPERATOR, so a
  // reference that meant "the row named X" would match any row. Only a scalar or a nested { model, where }.
  it("names an operator object", () => {
    expect(paramProblems("/f/:facilityId", { facilityId: { model: "Facility", where: { name: { $ne: null } } } })).toEqual([
      "params.facilityId.where.name is neither a scalar nor { model, where }",
    ]);
  });
  it("names an array, and an object that is almost a reference", () => {
    expect(paramProblems("/f/:facilityId", { facilityId: { model: "Facility", where: { name: ["a", "b"], companyId: { model: "Company" } } } })).toEqual([
      "params.facilityId.where.name is neither a scalar nor { model, where }",
      "params.facilityId.where.companyId is neither a scalar nor { model, where }",
    ]);
  });
  it("names one inside a nested reference", () => {
    expect(paramProblems("/f/:facilityId", { facilityId: { model: "Facility", where: { companyId: { model: "Company", where: { name: { $regex: "." } } } } } })).toEqual([
      "params.facilityId.where.companyId.where.name is neither a scalar nor { model, where }",
    ]);
  });
  it("accepts strings, numbers, booleans and null", () => {
    expect(paramProblems("/f/:facilityId", { facilityId: { model: "Facility", where: { name: "P2 Sauna", isActive: true, n: 3, description: null } } })).toEqual([]);
  });
});

describe("rowCountRefusal: a :param must name exactly one row on each arm (#104, the #135 review)", () => {
  const ref = { model: "Facility", where: { name: "P2 Sauna" } };
  it("refuses no row", () => {
    expect(rowCountRefusal("scenario s, :facilityId", ref, 0, "MongoDB")).toBe('scenario s, :facilityId {"name":"P2 Sauna"} matches no Facility on the MongoDB arm, not exactly 1');
  });
  it("refuses more than one row (resolveRef reads at most two)", () => {
    expect(rowCountRefusal("scenario s, :facilityId", ref, 2, "PostgreSQL")).toBe('scenario s, :facilityId {"name":"P2 Sauna"} matches more than one Facility on the PostgreSQL arm, not exactly 1');
  });
  it("accepts exactly one", () => {
    expect(rowCountRefusal("x", ref, 1, "MongoDB")).toBeNull();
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
