import { describe, expect, it, vi } from "vitest";
import { withAddedCompanyId, withAddedCompanyIdFrom } from "./added-company-id";

describe("#190 ADR-054's added companyId, supplied at the create site", () => {
  it("on MongoDB returns the very same data object, unchanged", () => {
    const data = { leaseId: "l1", tenantId: "t1" };
    const out = withAddedCompanyId(data, "c1", false);
    expect(out).toBe(data);
    expect(out).toEqual({ leaseId: "l1", tenantId: "t1" });
  });

  it("on PostgreSQL adds companyId to a copy, leaving the caller's object alone", () => {
    const data = { leaseId: "l1", tenantId: "t1" };
    const out = withAddedCompanyId(data, "c1", true);
    expect(out).toEqual({ leaseId: "l1", tenantId: "t1", companyId: "c1" });
    expect(data).toEqual({ leaseId: "l1", tenantId: "t1" });
  });

  it("on PostgreSQL refuses a create with no Company", () => {
    expect(() => withAddedCompanyId({ a: 1 }, "", true)).toThrow(/needs its companyId/);
  });

  it("asks for the parent's Company on PostgreSQL only: MongoDB makes no extra query", async () => {
    const lookup = vi.fn(async () => "c9");
    const data = { utilityCompanyId: "u1" };
    expect(await withAddedCompanyIdFrom(data, lookup, false)).toBe(data);
    expect(lookup).not.toHaveBeenCalled();
    expect(await withAddedCompanyIdFrom(data, lookup, true)).toEqual({ utilityCompanyId: "u1", companyId: "c9" });
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
