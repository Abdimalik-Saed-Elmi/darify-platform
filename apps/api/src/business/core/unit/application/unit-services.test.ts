import { describe, expect, it } from "vitest";
import { UNIT_MONEY_NOT_CENTS, UNIT_TYPE_UNAVAILABLE, UnitRuleError } from "../domain/unit";
import { BulkCreateUnits, CreateUnit } from "./create-units";
import { BulkAssignUnitType, DeleteUnit, UpdateUnit } from "./edit-units";
import { ListCompanyUnits } from "./read-units";
import type { CompanyWritability, UnitActor } from "./unit-access";
import type { UnitAuditTrail, UnitPlanLimits, UnitPmFacts, UnitRepository, UnitRow, UnitTransactions } from "./unit-ports";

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
/** A transaction over recorders: the work runs on the same ports; `began` counts the transactions opened. */
function txOver(repo: UnitRepository, audit: UnitAuditTrail) {
  let began = 0;
  const t: UnitTransactions = {
    async run(work) {
      began++;
      return work({ units: repo, audit });
    },
  };
  return { t, began: () => began };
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
      new BulkAssignUnitType(repo.port, txOver(repo.port, audit.port).t, writable).execute({ actor, companyId: C, body, parse: (r) => ((parsed = true), parse(r)) }),
    );
    expect(e.statusCode).toBe(403);
    expect(parsed).toBe(false);
    expect(repo.calls).toEqual([]);
    expect(audit.calls).toEqual([]);
  });

  it("refuses a read-only Company with 403 before the body is validated (403 before 400)", async () => {
    const repo = recorder<UnitRepository>({});
    const e = await refusal(
      new BulkAssignUnitType(repo.port, txOver(repo.port, recorder<UnitAuditTrail>({}).port).t, readOnly).execute({ actor: admin, companyId: C, body: { unitIds: [] }, parse: () => ({ ok: false, fieldErrors: { unitIds: ["Select at least one unit"] } }) as never }),
    );
    expect([e.statusCode, e.code, e.reason]).toEqual([403, "COMPANY_READ_ONLY", "COMPANY_DISABLED"]);
    expect(repo.calls).toEqual([]);
  });

  it("refuses a manager a Unit of a Building outside his scope, and reassigns nothing", async () => {
    const repo = recorder<UnitRepository>({
      activeUnitTypeRow: async () => type,
      liveUnitsAmong: async () => [{ id: "u1", buildingId: "b-mine" }, { id: "u2", buildingId: "b-not-mine" }],
    });
    const e = await refusal(new BulkAssignUnitType(repo.port, txOver(repo.port, recorder<UnitAuditTrail>({}).port).t, writable).execute({ actor: manager, companyId: C, body, parse }));
    expect([e.statusCode, e.code]).toEqual([403, "BUILDING_ACCESS_DENIED"]);
    expect(repo.names()).toEqual(["activeUnitTypeRow", "liveUnitsAmong"]);
  });

  it("reassigns each Unit once, in the Company, and writes the audit row", async () => {
    const repo = recorder<UnitRepository>({
      activeUnitTypeRow: async () => type,
      liveUnitsAmong: async () => [{ id: "u1", buildingId: "b-mine" }, { id: "u2", buildingId: "b-mine" }],
      lockUnitTypeForAssignment: async () => true,
      assignUnitType: async () => 2,
    });
    const audit = recorder<UnitAuditTrail>({ unitTypeBulkAssigned: async () => undefined });
    const out = await new BulkAssignUnitType(repo.port, txOver(repo.port, audit.port).t, writable).execute({ actor: manager, companyId: C, body, parse });
    expect(out).toEqual({ updatedCount: 2, unitTypeId: "t1", unitTypeName: "Shop" });
    expect(repo.calls.find(([n]) => n === "liveUnitsAmong")?.[1]).toEqual([C, ["u1", "u2"]]);
    expect(repo.calls.find(([n]) => n === "assignUnitType")?.[1].slice(0, 3)).toEqual([C, ["u1", "u2"], "t1"]);
    expect(audit.names()).toEqual(["unitTypeBulkAssigned"]);
    // #155: the type is locked, then the Units reassigned, in the transaction the audit row is written in.
    expect(repo.names()).toEqual(["activeUnitTypeRow", "liveUnitsAmong", "lockUnitTypeForAssignment", "assignUnitType"]);
  });
});

describe("DeleteUnit without a route", () => {
  const pm = recorder<UnitPmFacts>({ liveMaintenanceCount: async () => 0 });

  it("refuses a manager a Building outside his scope before any read", async () => {
    const repo = recorder<UnitRepository>({});
    const e = await refusal(new DeleteUnit(repo.port, txOver(repo.port, recorder<UnitAuditTrail>({}).port).t, writable, pm.port).execute({ actor: manager, companyId: C, buildingId: "b-not-mine", unitId: "u1" }));
    expect(e.code).toBe("BUILDING_ACCESS_DENIED");
    expect(repo.calls).toEqual([]);
  });

  it("refuses a Unit with a live Ownership, and marks nothing", async () => {
    const repo = recorder<UnitRepository>({ findLiveInBuilding: async () => ({ id: "u1", unitNumber: "A1" }), liveOwnershipCount: async () => 1 });
    const e = await refusal(new DeleteUnit(repo.port, txOver(repo.port, recorder<UnitAuditTrail>({}).port).t, writable, pm.port).execute({ actor: admin, companyId: C, buildingId: "b1", unitId: "u1" }));
    expect([e.statusCode, e.message]).toEqual([400, "Cannot delete unit: active ownerships (1) or maintenance records (0)."]);
    expect(repo.names()).not.toContain("softDelete");
  });

  it("only ever MARKS a Unit deleted (the repository has no removal), then writes the audit row - in ONE transaction (#171)", async () => {
    const repo = recorder<UnitRepository>({ findLiveInBuilding: async () => ({ id: "u1", unitNumber: "A1" }), liveOwnershipCount: async () => 0, softDelete: async () => undefined });
    const audit = recorder<UnitAuditTrail>({ unitDeleted: async () => undefined });
    const tx = txOver(repo.port, audit.port);
    await new DeleteUnit(repo.port, tx.t, writable, pm.port).execute({ actor: admin, companyId: C, buildingId: "b1", unitId: "u1" });
    expect(repo.names()).toEqual(["findLiveInBuilding", "liveOwnershipCount", "softDelete"]);
    expect(audit.names()).toEqual(["unitDeleted"]);
    expect(tx.began()).toBe(1);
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

/**
 * #155 (the owner's unit-type rulings of 7 Dec extended to the Unit; RUN.md backlog rows 15-16; and the race of the
 * #167 review), in the SERVICES, so a job or an import obeys them too. A stateful fake whose transaction puts every
 * Unit, RentalProfile and audit row back when the work throws, as a database rolls back.
 */
describe("#155 the Unit's money rulings and the type lock, without a route", () => {
  type U = { id: string; unitNumber: string; buildingId: string; floorNumber: number; unitTypeId: string | null; monthlyRent: number | null; serviceChargeOverride: number | null };
  function world(opts: { auditFails?: boolean; typeGoneInTx?: boolean } = {}) {
    const units: U[] = [{ id: "u1", unitNumber: "A1", buildingId: "b-mine", floorNumber: 1, unitTypeId: "t-old", monthlyRent: 400, serviceChargeOverride: null }];
    const profiles: Array<{ unitId: string; monthlyRent: number | null; serviceChargeOverride: number | null }> = [{ unitId: "u1", monthlyRent: 400, serviceChargeOverride: null }];
    const audited: string[] = [];
    const order: string[] = [];
    let inTx = false;
    const typeRow = { id: "t-shop", name: "Shop", rooms: 1, bathrooms: null, laundryRooms: null, kitchens: null, unitSizeSm: null };
    const repo = {
      liveBuilding: async () => (order.push("building"), { id: "b-mine", floors: 4 }),
      facilityInCompany: async () => true,
      activeUnitType: async (id: string) => (order.push(`type ${id}`), id === "t-shop" ? typeRow : null),
      activeUnitTypeRow: async (id: string) => (order.push(`type row ${id}`), id === "t-shop" ? typeRow : null),
      lockUnitTypeForAssignment: async (id: string) => {
        order.push(`lock ${id}${inTx ? "" : " OUTSIDE A TRANSACTION"}`);
        return id === "t-shop" && !opts.typeGoneInTx;
      },
      ensureBuildingProperty: async () => "p1",
      findLiveInBuilding: async (_c: string, _b: string, id: string) => (units.find((u) => u.id === id) as unknown as UnitRow) ?? null,
      liveUnitsAmong: async (_c: string, ids: string[]) => units.filter((u) => ids.includes(u.id)),
      liveOwnershipCount: async () => 0,
      softDelete: async (id: string) => {
        order.push("mark deleted");
        units.splice(units.findIndex((u) => u.id === id), 1);
      },
      createUnit: async (data: Record<string, unknown>) => {
        order.push("create");
        const u = { id: `u${units.length + 1}`, unitNumber: String(data.unitNumber), buildingId: "b-mine", floorNumber: Number(data.floorNumber), unitTypeId: (data.unitTypeId as string) ?? null, monthlyRent: (data.monthlyRent as number) ?? null, serviceChargeOverride: (data.serviceChargeOverride as number) ?? null };
        units.push(u);
        profiles.push({ unitId: u.id, monthlyRent: u.monthlyRent, serviceChargeOverride: u.serviceChargeOverride });
        return u as unknown as UnitRow;
      },
      createUnits: async (rows: Array<Record<string, unknown>>) => Promise.all(rows.map((r) => repo.createUnit(r))),
      existingUnitNumbers: async () => [],
      updateUnit: async (id: string, data: Record<string, unknown>) => {
        order.push("update");
        const u = units.find((x) => x.id === id)!;
        Object.assign(u, data);
        Object.assign(profiles.find((p) => p.unitId === id)!, ("monthlyRent" in data ? { monthlyRent: data.monthlyRent } : {}), ("serviceChargeOverride" in data ? { serviceChargeOverride: data.serviceChargeOverride } : {}));
        return { ...u } as unknown as UnitRow;
      },
      assignUnitType: async (_c: string, ids: string[], typeId: string) => {
        order.push("assign");
        for (const u of units) if (ids.includes(u.id)) u.unitTypeId = typeId;
        return ids.length;
      },
    } as unknown as UnitRepository;
    const fail = async (what: string) => {
      order.push(`audit ${what}`);
      if (opts.auditFails) throw new Error("audit store down");
      audited.push(what);
    };
    const audit = {
      unitCreated: () => fail("create"),
      unitsBulkCreated: () => fail("bulk"),
      unitUpdated: () => fail("update"),
      unitDeleted: () => fail("delete"),
      unitTypeBulkAssigned: () => fail("assign"),
    } as unknown as UnitAuditTrail;
    const tx: UnitTransactions = {
      async run(work) {
        const snapshot = JSON.stringify({ units, profiles, audited });
        inTx = true;
        try {
          return await work({ units: repo, audit });
        } catch (e) {
          const back = JSON.parse(snapshot);
          units.splice(0, units.length, ...back.units);
          profiles.splice(0, profiles.length, ...back.profiles);
          audited.splice(0, audited.length, ...back.audited);
          throw e;
        } finally {
          inTx = false;
        }
      },
    };
    const pm = { withDerivedOccupancy: (u: UnitRow) => u, liveMaintenanceCount: async () => 0 } as unknown as UnitPmFacts;
    const plans: UnitPlanLimits = { refusal: async () => null };
    return {
      units,
      profiles,
      audited,
      order,
      create: new CreateUnit(repo, tx, writable, plans),
      bulk: new BulkCreateUnits(repo, tx, writable, plans),
      update: new UpdateUnit(repo, tx, writable, pm),
      remove: new DeleteUnit(repo, tx, writable, pm),
      assign: new BulkAssignUnitType(repo, tx, writable),
    };
  }
  const asIs = <T,>(raw: unknown) => ({ ok: true as const, data: raw as T });
  const NOT_CENTS = (key: string) => ({ [key]: [UNIT_MONEY_NOT_CENTS] });

  it("row 15: a rent or an override finer than a cent - or not a number from 0 - is REFUSED by create, bulk and update, before anything is written; never rounded", async () => {
    for (const [key, bad] of [["monthlyRent", 450.555], ["serviceChargeOverride", 12.345], ["annualRent", 0.1 + 0.2], ["dailyRent", -1], ["weeklyRent", Number.NaN], ["biAnnualRent", Number.POSITIVE_INFINITY]] as const) {
      const w = world();
      const c = await refusal(w.create.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { unitNumber: "N1", floorNumber: 1, [key]: bad }, parse: asIs }));
      expect([c.code, c.fieldErrors], `${key} ${bad} create`).toEqual(["VALIDATION", NOT_CENTS(key)]);
      const b = await refusal(w.bulk.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { defaults: { floorNumber: 1 }, units: [{ unitNumber: "K1" }, { unitNumber: "K2", [key]: bad }], skipExisting: false }, parse: asIs }));
      expect([b.code, b.fieldErrors], `${key} ${bad} bulk`).toEqual(["VALIDATION", NOT_CENTS(`units.1.${key}`)]);
      const d = await refusal(w.bulk.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { defaults: { floorNumber: 1, [key]: bad }, units: [{ unitNumber: "K3" }], skipExisting: false }, parse: asIs }));
      expect([d.code, d.fieldErrors], `${key} ${bad} bulk defaults`).toEqual(["VALIDATION", NOT_CENTS(`defaults.${key}`)]);
      const u = await refusal(w.update.execute({ actor: admin, companyId: C, buildingId: "b-mine", unitId: "u1", body: { [key]: bad }, parse: asIs }));
      expect([u.code, u.fieldErrors], `${key} ${bad} update`).toEqual(["VALIDATION", NOT_CENTS(key)]);
      expect(w.units.map((x) => x.id), `${key} ${bad}`).toEqual(["u1"]);
      expect(w.order.filter((o) => o === "create" || o === "update"), `${key} ${bad}`).toEqual([]);
    }
    // 0, null and whole cents keep their meanings, written as given.
    const w = world();
    await w.update.execute({ actor: admin, companyId: C, buildingId: "b-mine", unitId: "u1", body: { monthlyRent: 450.55, serviceChargeOverride: 0 }, parse: asIs });
    expect(w.units[0]).toMatchObject({ monthlyRent: 450.55, serviceChargeOverride: 0 });
    await w.update.execute({ actor: admin, companyId: C, buildingId: "b-mine", unitId: "u1", body: { serviceChargeOverride: null }, parse: asIs });
    expect(w.units[0].serviceChargeOverride).toBeNull();
  });

  it("row 16, PUT: the change, pm's rental values and the audit row are ONE transaction - a failing audit write leaves the Unit and its RentalProfile as they were", async () => {
    const w = world({ auditFails: true });
    await expect(w.update.execute({ actor: admin, companyId: C, buildingId: "b-mine", unitId: "u1", body: { monthlyRent: 999, serviceChargeOverride: 5, unitTypeId: "t-shop" }, parse: asIs })).rejects.toThrow("audit store down");
    expect(w.units).toEqual([{ id: "u1", unitNumber: "A1", buildingId: "b-mine", floorNumber: 1, unitTypeId: "t-old", monthlyRent: 400, serviceChargeOverride: null }]);
    expect(w.profiles).toEqual([{ unitId: "u1", monthlyRent: 400, serviceChargeOverride: null }]);
    expect(w.audited).toEqual([]);
    expect(w.order).toEqual(["building", "type t-shop", "lock t-shop", "update", "audit update"]);
  });

  it("row 16, bulk-assign: the reassignment and its audit row are ONE transaction - a failing audit write re-types nothing", async () => {
    const w = world({ auditFails: true });
    await expect(w.assign.execute({ actor: admin, companyId: C, body: { unitIds: ["u1"], unitTypeId: "t-shop" }, parse: asIs })).rejects.toThrow("audit store down");
    expect(w.units[0].unitTypeId).toBe("t-old");
    expect(w.order).toEqual(["type row t-shop", "lock t-shop", "assign", "audit assign"]);
  });

  it("#171, create and bulk create: the Units, their RentalProfiles and the audit row are ONE transaction - a failing audit write leaves none of them", async () => {
    const w = world({ auditFails: true });
    await expect(w.create.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { unitNumber: "N1", floorNumber: 1, monthlyRent: 5 }, parse: asIs })).rejects.toThrow("audit store down");
    await expect(w.bulk.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { units: [{ unitNumber: "K1", floorNumber: 1 }, { unitNumber: "K2", floorNumber: 2 }], skipExisting: false }, parse: asIs })).rejects.toThrow("audit store down");
    expect(w.units.map((u) => u.id)).toEqual(["u1"]);
    expect(w.profiles.map((p) => p.unitId)).toEqual(["u1"]);
    expect(w.audited).toEqual([]);
    expect(w.order.filter((o) => o.startsWith("create") || o.startsWith("audit"))).toEqual(["create", "audit create", "create", "create", "audit bulk"]);
  });

  it("#171, delete: the mark and its audit row are ONE transaction - a failing audit write leaves the Unit live", async () => {
    const w = world({ auditFails: true });
    await expect(w.remove.execute({ actor: admin, companyId: C, buildingId: "b-mine", unitId: "u1" })).rejects.toThrow("audit store down");
    expect(w.units.map((u) => u.id)).toEqual(["u1"]);
    expect(w.order).toEqual(["mark deleted", "audit delete"]);
  });

  it("THE RACE: every path that points a Unit at a type locks it IN the write's transaction; a type deleted meanwhile refuses the write and writes nothing", async () => {
    const ok = world();
    await ok.create.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { unitNumber: "N1", floorNumber: 1, unitTypeId: "t-shop" }, parse: asIs });
    await ok.bulk.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { units: [{ unitNumber: "K1", floorNumber: 1, unitTypeId: "t-shop" }, { unitNumber: "K2", floorNumber: 2 }], skipExisting: false }, parse: asIs });
    await ok.update.execute({ actor: admin, companyId: C, buildingId: "b-mine", unitId: "u1", body: { unitTypeId: "t-shop" }, parse: asIs });
    await ok.assign.execute({ actor: admin, companyId: C, body: { unitIds: ["u1"], unitTypeId: "t-shop" }, parse: asIs });
    expect(ok.order.filter((o) => o.startsWith("lock"))).toEqual(["lock t-shop", "lock t-shop", "lock t-shop", "lock t-shop"]);
    // A PUT that names no type, and a create without one, take no lock.
    const none = world();
    await none.update.execute({ actor: admin, companyId: C, buildingId: "b-mine", unitId: "u1", body: { monthlyRent: 1 }, parse: asIs });
    await none.create.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { unitNumber: "N9", floorNumber: 1 }, parse: asIs });
    expect(none.order.filter((o) => o.startsWith("lock"))).toEqual([]);

    const gone = world({ typeGoneInTx: true });
    const c = await refusal(gone.create.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { unitNumber: "N1", floorNumber: 1, unitTypeId: "t-shop" }, parse: asIs }));
    expect([c.statusCode, c.message]).toEqual([400, UNIT_TYPE_UNAVAILABLE]);
    const b = await refusal(gone.bulk.execute({ actor: admin, companyId: C, buildingId: "b-mine", body: { units: [{ unitNumber: "K1", floorNumber: 1 }, { unitNumber: "K2", floorNumber: 2, unitTypeId: "t-shop" }], skipExisting: false }, parse: asIs }));
    expect([b.statusCode, b.message]).toEqual([400, `Row 2: ${UNIT_TYPE_UNAVAILABLE}`]);
    const u = await refusal(gone.update.execute({ actor: admin, companyId: C, buildingId: "b-mine", unitId: "u1", body: { unitTypeId: "t-shop", monthlyRent: 1 }, parse: asIs }));
    expect([u.statusCode, u.message]).toEqual([400, UNIT_TYPE_UNAVAILABLE]);
    const a = await refusal(gone.assign.execute({ actor: admin, companyId: C, body: { unitIds: ["u1"], unitTypeId: "t-shop" }, parse: asIs }));
    expect([a.statusCode, a.message]).toEqual([404, "Unit type not found"]);
    expect(gone.units).toEqual([{ id: "u1", unitNumber: "A1", buildingId: "b-mine", floorNumber: 1, unitTypeId: "t-old", monthlyRent: 400, serviceChargeOverride: null }]);
    expect(gone.audited).toEqual([]);
    expect(gone.order.filter((o) => o.includes("OUTSIDE"))).toEqual([]);
  });
});
