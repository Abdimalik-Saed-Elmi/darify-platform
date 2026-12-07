import { describe, expect, it } from "vitest";
import { UnitRuleError } from "../domain/unit";
import { BulkAssignUnitType, DeleteUnit } from "./edit-units";
import { ListCompanyUnits } from "./read-units";
import type { CompanyWritability, UnitActor } from "./unit-access";
import type { UnitAuditTrail, UnitPmFacts, UnitRepository } from "./unit-ports";

/**
 * Issue #108: THE SERVICES REFUSE WITHOUT THE ROUTE. A job, an export, an import or a webhook calls a unit service
 * with no guard in front of it, so each service asks again who may use the Company's Units, whether a manager's
 * Building is in scope, and whether the Company may write - and refuses before it reads a body or touches a row.
 * Nothing is removed: a Unit is only ever marked deleted.
 */

const C = "c1";
const admin: UnitActor = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager: UnitActor = { userId: "u-manager", role: "MANAGER", companyId: C, managerBuildingIds: ["b-mine"] };
const managerNoBuilding: UnitActor = { userId: "u-m2", role: "MANAGER", companyId: C, managerBuildingIds: [] };
const tenant: UnitActor = { userId: "u-tenant", role: "TENANT", companyId: C };
const otherAdmin: UnitActor = { userId: "u-other", role: "ADMIN", companyId: "c2" };

/** A repository that records every call and answers from `answers`; an unanswered method throws (it must not be reached). */
function recorder<T extends object>(answers: Record<string, (...a: unknown[]) => unknown>) {
  const calls: Array<[string, unknown[]]> = [];
  const port = new Proxy({} as T, {
    get: (_t, p: string) => async (...args: unknown[]) => {
      calls.push([p, args]);
      if (!(p in answers)) throw new Error(`unexpected call ${p}`);
      return answers[p](...args);
    },
  });
  return { port, calls, names: () => calls.map(([n]) => n) };
}
const writable: CompanyWritability = { readOnlyReason: async () => null };
const readOnly: CompanyWritability = { readOnlyReason: async () => "COMPANY_DISABLED" };

const refusal = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(UnitRuleError);
  return e as UnitRuleError;
};

describe("BulkAssignUnitType without a route", () => {
  const parse = (raw: unknown) => ({ ok: true as const, data: raw as { unitIds: string[]; unitTypeId: string } });
  const body = { unitIds: ["u1", "u2", "u1"], unitTypeId: "t1" };
  const type = { id: "t1", name: "Shop", rooms: 1, bathrooms: null, laundryRooms: null, kitchens: null, unitSizeSm: null };

  it.each([
    ["a TENANT", tenant],
    ["another Company's ADMIN", otherAdmin],
    ["a MANAGER with no Building", managerNoBuilding],
  ])("refuses %s with 403 before the body is read or a row touched", async (_n, actor) => {
    const repo = recorder<UnitRepository>({});
    const audit = recorder<UnitAuditTrail>({});
    let parsed = false;
    const e = await refusal(
      new BulkAssignUnitType(repo.port, audit.port, writable).execute({ actor, companyId: C, body, parse: (r) => ((parsed = true), parse(r)) }),
    );
    expect(e.statusCode).toBe(403);
    expect(parsed).toBe(false);
    expect(repo.calls).toEqual([]);
    expect(audit.calls).toEqual([]);
  });

  it("refuses a read-only Company with 403 before the body is validated (403 before 400)", async () => {
    const repo = recorder<UnitRepository>({});
    const e = await refusal(
      new BulkAssignUnitType(repo.port, recorder<UnitAuditTrail>({}).port, readOnly).execute({ actor: admin, companyId: C, body: { unitIds: [] }, parse: () => ({ ok: false, fieldErrors: { unitIds: ["Select at least one unit"] } }) as never }),
    );
    expect([e.statusCode, e.code, e.reason]).toEqual([403, "COMPANY_READ_ONLY", "COMPANY_DISABLED"]);
    expect(repo.calls).toEqual([]);
  });

  it("refuses a manager a Unit of a Building outside his scope, and reassigns nothing", async () => {
    const repo = recorder<UnitRepository>({
      activeUnitTypeRow: async () => type,
      liveUnitsAmong: async () => [{ id: "u1", buildingId: "b-mine" }, { id: "u2", buildingId: "b-not-mine" }],
    });
    const e = await refusal(new BulkAssignUnitType(repo.port, recorder<UnitAuditTrail>({}).port, writable).execute({ actor: manager, companyId: C, body, parse }));
    expect([e.statusCode, e.code]).toEqual([403, "BUILDING_ACCESS_DENIED"]);
    expect(repo.names()).toEqual(["activeUnitTypeRow", "liveUnitsAmong"]);
  });

  it("reassigns each Unit once, in the Company, and writes the audit row", async () => {
    const repo = recorder<UnitRepository>({
      activeUnitTypeRow: async () => type,
      liveUnitsAmong: async () => [{ id: "u1", buildingId: "b-mine" }, { id: "u2", buildingId: "b-mine" }],
      assignUnitType: async () => 2,
    });
    const audit = recorder<UnitAuditTrail>({ unitTypeBulkAssigned: async () => undefined });
    const out = await new BulkAssignUnitType(repo.port, audit.port, writable).execute({ actor: manager, companyId: C, body, parse });
    expect(out).toEqual({ updatedCount: 2, unitTypeId: "t1", unitTypeName: "Shop" });
    expect(repo.calls.find(([n]) => n === "liveUnitsAmong")?.[1]).toEqual([C, ["u1", "u2"]]);
    expect(repo.calls.find(([n]) => n === "assignUnitType")?.[1].slice(0, 3)).toEqual([C, ["u1", "u2"], "t1"]);
    expect(audit.names()).toEqual(["unitTypeBulkAssigned"]);
  });
});

describe("DeleteUnit without a route", () => {
  const pm = recorder<UnitPmFacts>({ liveMaintenanceCount: async () => 0 });

  it("refuses a manager a Building outside his scope before any read", async () => {
    const repo = recorder<UnitRepository>({});
    const e = await refusal(new DeleteUnit(repo.port, recorder<UnitAuditTrail>({}).port, writable, pm.port).execute({ actor: manager, companyId: C, buildingId: "b-not-mine", unitId: "u1" }));
    expect(e.code).toBe("BUILDING_ACCESS_DENIED");
    expect(repo.calls).toEqual([]);
  });

  it("refuses a Unit with a live Ownership, and marks nothing", async () => {
    const repo = recorder<UnitRepository>({ findLiveInBuilding: async () => ({ id: "u1", unitNumber: "A1" }), liveOwnershipCount: async () => 1 });
    const e = await refusal(new DeleteUnit(repo.port, recorder<UnitAuditTrail>({}).port, writable, pm.port).execute({ actor: admin, companyId: C, buildingId: "b1", unitId: "u1" }));
    expect([e.statusCode, e.message]).toEqual([400, "Cannot delete unit: active ownerships (1) or maintenance records (0)."]);
    expect(repo.names()).not.toContain("softDelete");
  });

  it("only ever MARKS a Unit deleted (the repository has no removal), then writes the audit row", async () => {
    const repo = recorder<UnitRepository>({ findLiveInBuilding: async () => ({ id: "u1", unitNumber: "A1" }), liveOwnershipCount: async () => 0, softDelete: async () => undefined });
    const audit = recorder<UnitAuditTrail>({ unitDeleted: async () => undefined });
    await new DeleteUnit(repo.port, audit.port, writable, pm.port).execute({ actor: admin, companyId: C, buildingId: "b1", unitId: "u1" });
    expect(repo.names()).toEqual(["findLiveInBuilding", "liveOwnershipCount", "softDelete"]);
    expect(audit.names()).toEqual(["unitDeleted"]);
  });
});

describe("ListCompanyUnits without a route", () => {
  it("refuses a manager with no Building, and another Company's admin, before the query is parsed", async () => {
    for (const actor of [managerNoBuilding, otherAdmin, tenant]) {
      const repo = recorder<UnitRepository>({});
      let parsed = false;
      const e = await refusal(
        new ListCompanyUnits(repo.port, recorder<UnitPmFacts>({}).port).execute({ actor, companyId: C, query: {}, parse: () => ((parsed = true), { ok: true, data: { forLeaseAssignment: false } }) }),
      );
      expect(e.statusCode).toBe(403);
      expect(parsed).toBe(false);
      expect(repo.calls).toEqual([]);
    }
  });

  it("refuses a manager the list of a Building outside his scope", async () => {
    const repo = recorder<UnitRepository>({ buildingInCompany: async () => true });
    const e = await refusal(
      new ListCompanyUnits(repo.port, recorder<UnitPmFacts>({}).port).execute({ actor: manager, companyId: C, query: {}, parse: () => ({ ok: true, data: { forLeaseAssignment: false, buildingId: "b-not-mine" } }) }),
    );
    expect(e.code).toBe("BUILDING_ACCESS_DENIED");
    expect(repo.names()).toEqual(["buildingInCompany"]);
  });
});

describe("nothing is hard-deleted", () => {
  it("the Prisma repository never calls delete or deleteMany; a Unit is marked deleted", async () => {
    const fs = await import("fs");
    const src = fs.readFileSync(new URL("../infrastructure/prisma-unit.repository.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/\.(delete|deleteMany)\s*\(/);
    expect(src).toMatch(/isDeleted: true/);
  });
});
