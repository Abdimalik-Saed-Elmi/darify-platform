/*
 * Issue #134: the read harness's route table is the lane's Express registrations PLUS the routes the lane
 * CLAIMS that NestJS now serves (ported-claims.ts). Proved both ways: a claim NestJS serves joins the table;
 * a claim it does not serve, or one the lane's Express routers still register, refuses the harness.
 */
import { describe, expect, it } from "vitest";
import { routeTableWithPorted } from "./ported-claims";

const express = [
  { method: "GET", path: "/api/v1/admin/facilities/:facilityId" },
  { method: "GET", path: "/api/v1/admin/unit-types" },
];
const nest = [
  { method: "POST", path: "/api/v1/admin/facilities" },
  { method: "GET", path: "/api/v1/admin/facilities" },
];

describe("routeTableWithPorted", () => {
  it("is the Express table, unchanged, when the lane claims nothing", () => {
    expect(routeTableWithPorted(express, nest, [])).toEqual(express);
  });
  it("adds each claimed route NestJS serves, sorted as the Express walk sorts", () => {
    expect(routeTableWithPorted(express, nest, ["GET /api/v1/admin/facilities"])).toEqual([
      { method: "GET", path: "/api/v1/admin/facilities" },
      { method: "GET", path: "/api/v1/admin/facilities/:facilityId" },
      { method: "GET", path: "/api/v1/admin/unit-types" },
    ]);
  });
  it("refuses a claim NestJS does not serve (it would be compared against the legacy 404)", () => {
    expect(() => routeTableWithPorted(express, nest, ["GET /api/v1/admin/persons"])).toThrow(/GET \/api\/v1\/admin\/persons.*NestJS does not serve/);
  });
  it("refuses a claim the lane's Express routers still register (a route is never live twice)", () => {
    expect(() => routeTableWithPorted(express, [...nest, { method: "GET", path: "/api/v1/admin/facilities/:facilityId" }], ["GET /api/v1/admin/facilities/:facilityId"])).toThrow(/Express routers still register it/);
  });
  it("refuses a claim that is not METHOD /path", () => {
    expect(() => routeTableWithPorted(express, nest, ["/api/v1/admin/facilities"])).toThrow(/METHOD \/path/);
  });
});
