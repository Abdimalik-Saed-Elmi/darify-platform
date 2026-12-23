import { describe, expect, it } from "vitest";
import { GetFacility, ListFacilities, type FacilityReader } from "./read-facilities";
import { FacilityRuleError, type FacilityRecord } from "../domain/facility";

/**
 * Issue #104: the facility reads check permission in the APPLICATION SERVICE as well as the route - an
 * export, a scheduled report or a job reads through these without the HTTP guard chain. A read needs the
 * Company's administrator, or one of its managers with a building in scope; it does NOT need a writable
 * Company (requireWritableCompany passes every GET), and it only ever reads the actor's own Company.
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager = { userId: "u-mgr", role: "MANAGER", companyId: C, managerBuildingIds: ["b-1"] };
const at = new Date("2026-12-06T09:00:00.000Z");
const row: FacilityRecord = { id: "f-1", name: "Pool", description: null, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, companyId: C };

function harness(found: FacilityRecord | null = row) {
  const calls: unknown[] = [];
  const reader: FacilityReader = {
    async list(q) {
      calls.push({ list: q });
      return [row];
    },
    async findLive(companyId, facilityId) {
      calls.push({ findLive: [companyId, facilityId] });
      return found;
    },
  };
  return { list: new ListFacilities(reader), get: new GetFacility(reader), calls };
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof FacilityRuleError) return { code: e.code, status: e.statusCode };
    throw e;
  }
  throw new Error("expected a refusal");
};

const OTHERS = [
  { ...admin, role: "TENANT" },
  { ...admin, role: "PROPERTY_OWNER" },
  { ...admin, role: "GLOBAL_ADMIN", companyId: null },
  { ...admin, role: "UTILITY_ADMIN" },
  { ...admin, companyId: "company-2" },
  { ...manager, managerBuildingIds: undefined },
];

describe("#104 ListFacilities", () => {
  it("pages as the Express handler did: page 1 and 50 by default, skip = (page - 1) * limit, the search passed on", async () => {
    const h = harness();
    expect(await h.list.execute({ actor: admin, companyId: C })).toEqual([row]);
    await h.list.execute({ actor: manager, companyId: C, search: "pool", page: 3, limit: 20 });
    expect(h.calls).toEqual([
      { list: { companyId: C, search: undefined, skip: 0, take: 50 } },
      { list: { companyId: C, search: "pool", skip: 40, take: 20 } },
    ]);
  });

  it("refuses a page or limit outside the request schema's bounds (page >= 1, 1 <= limit <= 100, integers)", async () => {
    for (const q of [{ page: 0 }, { limit: 0 }, { limit: 101 }, { page: 1.5 }]) {
      const h = harness();
      expect(await refusal(h.list.execute({ actor: admin, companyId: C, ...q })), JSON.stringify(q)).toEqual({ code: "BAD_PAGE", status: 400 });
      expect(h.calls).toEqual([]);
    }
  });

  it("refuses every actor that is not the Company's administrator or a manager in scope, before reading", async () => {
    for (const actor of OTHERS) {
      const h = harness();
      expect(await refusal(h.list.execute({ actor, companyId: C })), JSON.stringify(actor)).toEqual({ code: "NOT_PERMITTED", status: 403 });
      expect(h.calls).toEqual([]);
    }
  });
});

describe("#104 GetFacility", () => {
  it("answers a live Facility of the actor's Company", async () => {
    const h = harness();
    expect(await h.get.execute({ actor: admin, companyId: C, facilityId: "f-1" })).toEqual(row);
    expect(h.calls).toEqual([{ findLive: [C, "f-1"] }]);
  });

  it("is 404 when the Company has no live Facility with that id", async () => {
    expect(await refusal(harness(null).get.execute({ actor: manager, companyId: C, facilityId: "f-9" }))).toEqual({ code: "NOT_FOUND", status: 404 });
  });

  it("refuses every other actor before reading", async () => {
    for (const actor of OTHERS) {
      const h = harness();
      expect(await refusal(h.get.execute({ actor, companyId: C, facilityId: "f-1" })), JSON.stringify(actor)).toEqual({ code: "NOT_PERMITTED", status: 403 });
      expect(h.calls).toEqual([]);
    }
  });
});
