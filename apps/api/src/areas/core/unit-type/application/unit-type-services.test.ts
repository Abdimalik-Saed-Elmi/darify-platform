import { describe, expect, it } from "vitest";
import { BulkCreateUnitTypes, CreateUnitType, UNIT_TYPE_ITEM_FAILED } from "./create-unit-types";
import { DeleteUnitType, UpdateUnitType } from "./edit-unit-types";
import { GetUnitType, ListUnitTypes } from "./read-unit-types";
import type { CompanyWritability, UnitTypeActor } from "./unit-type-access";
import type { UnitTypeAuditTrail, UnitTypeRepository } from "./unit-type-ports";
import { UNIT_TYPE_NAME_TAKEN, UnitTypeRuleError, unitTypeNameTaken, type NewUnitType, type UnitTypePatch, type UnitTypeRecord } from "../domain/unit-type";

/**
 * Issue #105: the unit-type rules live in the APPLICATION SERVICES, not only in the routes. A job, an import, an
 * export or a webhook calls these without the HTTP guard chain, so each service checks again: the actor is the
 * Company's administrator, or one of its managers with a Building in scope; a write needs a writable Company; the
 * request schema's rules hold. And the Management Charge rate passes through UNCHANGED - no rounding (no money
 * behaviour moves with the port).
 */
const C = "company-1";
const admin: UnitTypeActor = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager: UnitTypeActor = { userId: "u-mgr", role: "MANAGER", companyId: C, managerBuildingIds: ["b-1"] };
const at = new Date("2026-12-07T09:00:00.000Z");

function harness(opts: { readOnly?: string | null; stored?: UnitTypeRecord[]; auditFails?: boolean; createFails?: boolean } = {}) {
  const rows: UnitTypeRecord[] = [...(opts.stored ?? [])];
  const order: string[] = [];
  const audited: string[] = [];
  let n = 0;
  const repo: UnitTypeRepository = {
    async create(input: NewUnitType) {
      order.push(`create ${input.name}`);
      if (opts.createFails) throw new Error("database down");
      if (rows.some((r) => r.companyId === input.companyId && r.name === input.name)) throw unitTypeNameTaken();
      const row: UnitTypeRecord = { id: `t-${++n}`, ...input, isDeleted: false, createdAt: at, updatedAt: at };
      rows.push(row);
      return row;
    },
    async namesOfCompany(companyId) {
      order.push("names");
      return rows.filter((r) => r.companyId === companyId).map((r) => r.name);
    },
    async list(q) {
      order.push("list");
      return rows.filter((r) => r.companyId === q.companyId && !r.isDeleted).slice(q.skip, q.skip + q.take);
    },
    async findLive(companyId, id) {
      order.push("find");
      return rows.find((r) => r.id === id && r.companyId === companyId && !r.isDeleted) ?? null;
    },
    async update(id, patch: UnitTypePatch) {
      order.push("update");
      const row = rows.find((r) => r.id === id)!;
      Object.assign(row, patch);
      return { ...row };
    },
    async softDelete(id) {
      order.push("softDelete");
      Object.assign(rows.find((r) => r.id === id)!, { isDeleted: true, isActive: false });
    },
  };
  const audit: UnitTypeAuditTrail = {
    async unitTypeCreated(t) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push(`CREATE ${t.id}`);
    },
    async unitTypeUpdated(_b, _a, id) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push(`UPDATE ${id}`);
    },
    async unitTypeDeleted(_b, id) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push(`DELETE ${id}`);
    },
  };
  const w: CompanyWritability = { async readOnlyReason() { order.push("writability"); return opts.readOnly ?? null; } };
  return {
    rows,
    order,
    audited,
    create: new CreateUnitType(repo, audit, w),
    bulk: new BulkCreateUnitTypes(repo, audit, w),
    update: new UpdateUnitType(repo, audit, w),
    remove: new DeleteUnitType(repo, audit, w),
    list: new ListUnitTypes(repo),
    get: new GetUnitType(repo),
  };
}
const stored = (id: string, name: string, extra: Partial<UnitTypeRecord> = {}): UnitTypeRecord => ({
  id, name, rooms: null, bathrooms: null, laundryRooms: null, kitchens: null, unitSizeSm: null, serviceChargeRate: 20, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, companyId: C, ...extra,
});

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof UnitTypeRuleError) return { code: e.code, status: e.statusCode, reason: e.reason ?? null };
    throw e;
  }
  throw new Error("expected a refusal");
};

describe("#105 the unit-type services: the rules a job or an import obeys too", () => {
  it("permission: anyone but the Company's ADMIN, or one of its MANAGERs with a Building, is refused by EVERY service, before anything is read or written", async () => {
    const outsiders: UnitTypeActor[] = [
      { userId: "x", role: "TENANT", companyId: C },
      { userId: "x", role: "PROPERTY_OWNER", companyId: C },
      { userId: "x", role: "GLOBAL_ADMIN", companyId: null },
      { userId: "x", role: "ADMIN", companyId: "another-company" },
      { userId: "x", role: "MANAGER", companyId: C, managerBuildingIds: [] },
      { userId: "x", role: "MANAGER", companyId: C },
    ];
    for (const actor of outsiders) {
      const h = harness({ stored: [stored("t-a", "2+1")] });
      const req = { actor, companyId: C };
      for (const p of [
        h.create.execute({ ...req, fields: { name: "X", serviceChargeRate: 5 } }),
        h.bulk.execute({ ...req, items: [{ name: "X" }] }),
        h.update.execute({ ...req, unitTypeId: "t-a", patch: { serviceChargeRate: 99 } }),
        h.remove.execute({ ...req, unitTypeId: "t-a" }),
        h.list.execute(req),
        h.get.execute({ ...req, unitTypeId: "t-a" }),
      ]) {
        expect(await refusal(p), JSON.stringify(actor)).toEqual({ code: "NOT_PERMITTED", status: 403, reason: null });
      }
      expect(h.order, JSON.stringify(actor)).toEqual([]);
      expect(h.rows[0].serviceChargeRate).toBe(20);
    }
  });

  it("a read-only Company: every write refused with the guard's reason; reads still answer (requireWritableCompany lets GETs through)", async () => {
    const h = harness({ readOnly: "MEMBERSHIP_EXPIRED", stored: [stored("t-a", "2+1")] });
    for (const p of [
      h.create.execute({ actor: admin, companyId: C, fields: { name: "X" } }),
      h.bulk.execute({ actor: manager, companyId: C, items: [{ name: "X" }] }),
      h.update.execute({ actor: admin, companyId: C, unitTypeId: "t-a", patch: { serviceChargeRate: 99 } }),
      h.remove.execute({ actor: manager, companyId: C, unitTypeId: "t-a" }),
    ]) {
      expect(await refusal(p)).toEqual({ code: "COMPANY_READ_ONLY", status: 403, reason: "MEMBERSHIP_EXPIRED" });
    }
    expect(h.rows).toEqual([stored("t-a", "2+1")]);
    expect((await h.list.execute({ actor: manager, companyId: C })).map((t) => t.name)).toEqual(["2+1"]);
    expect((await h.get.execute({ actor: admin, companyId: C, unitTypeId: "t-a" })).name).toBe("2+1");
  });

  it("THE MONEY TERM: the rate is stored exactly as given - unrounded, 0 kept as 0, absent as null - and an edit writes it as given, null clearing it", async () => {
    const h = harness();
    expect((await h.create.execute({ actor: admin, companyId: C, fields: { name: "A", serviceChargeRate: 12.345 } })).serviceChargeRate).toBe(12.345);
    expect((await h.create.execute({ actor: admin, companyId: C, fields: { name: "B", serviceChargeRate: 0 } })).serviceChargeRate).toBe(0);
    expect((await h.create.execute({ actor: admin, companyId: C, fields: { name: "C" } })).serviceChargeRate).toBeNull();
    expect((await h.update.execute({ actor: admin, companyId: C, unitTypeId: "t-1", patch: { serviceChargeRate: 0.1 + 0.2 } })).serviceChargeRate).toBe(0.1 + 0.2);
    expect((await h.update.execute({ actor: admin, companyId: C, unitTypeId: "t-1", patch: { serviceChargeRate: null } })).serviceChargeRate).toBeNull();
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await refusal(h.create.execute({ actor: admin, companyId: C, fields: { name: "Bad", serviceChargeRate: bad } }))).toMatchObject({ code: "BAD_RATE", status: 400 });
    }
  });

  it("create: absent numbers null and isActive true, the row then the audit row; a failing audit write leaves the row (no transaction, as Express)", async () => {
    const h = harness({ auditFails: true });
    await expect(h.create.execute({ actor: manager, companyId: C, fields: { name: "  Studio  " } })).rejects.toThrow("audit store down");
    expect(h.rows).toEqual([stored("t-1", "Studio", { serviceChargeRate: null })]);
    expect(h.order).toEqual(["writability", "create Studio", "audit"]);
  });

  it("the request schema's rules once more: name, counts, size, batch size, an empty patch", async () => {
    const h = harness();
    const req = { actor: admin, companyId: C };
    expect(await refusal(h.create.execute({ ...req, fields: { name: "   " } }))).toMatchObject({ code: "NAME_REQUIRED" });
    expect(await refusal(h.create.execute({ ...req, fields: { name: "N".repeat(101) } }))).toMatchObject({ code: "NAME_TOO_LONG" });
    expect(await refusal(h.create.execute({ ...req, fields: { name: "R", rooms: 1.5 } }))).toMatchObject({ code: "BAD_COUNT" });
    expect(await refusal(h.create.execute({ ...req, fields: { name: "S", unitSizeSm: 0 } }))).toMatchObject({ code: "BAD_SIZE" });
    expect(await refusal(h.bulk.execute({ ...req, items: [] }))).toMatchObject({ code: "BATCH_SIZE" });
    expect(await refusal(h.bulk.execute({ ...req, items: Array.from({ length: 51 }, (_, i) => ({ name: `T${i}` })) }))).toMatchObject({ code: "BATCH_SIZE" });
    expect(await refusal(h.bulk.execute({ ...req, items: [{ name: "Fine" }, { name: "Bad", serviceChargeRate: -1 }] }))).toMatchObject({ code: "BAD_RATE" });
    expect(await refusal(h.update.execute({ ...req, unitTypeId: "t-x", patch: {} }))).toMatchObject({ code: "EMPTY_PATCH" });
    expect(h.rows).toEqual([]);
  });

  it("bulk, as Express: a stored name (a soft-deleted one too) and a batch repeat are refused case-folded; the rest are created and audited one by one", async () => {
    const h = harness({ stored: [stored("t-old", "Old Type", { isDeleted: true, isActive: false }), stored("t-shop", "Shop")] });
    const r = await h.bulk.execute({ actor: admin, companyId: C, items: [{ name: "shop" }, { name: "old type" }, { name: "Fresh", serviceChargeRate: 7.25 }, { name: "FRESH" }] });
    expect(r.created.map((t) => [t.name, t.serviceChargeRate])).toEqual([["Fresh", 7.25]]);
    expect(r.errors).toEqual([
      { index: 0, name: "shop", error: UNIT_TYPE_NAME_TAKEN },
      { index: 1, name: "old type", error: UNIT_TYPE_NAME_TAKEN },
      { index: 3, name: "FRESH", error: "Duplicate name in this batch (same as row 3)" },
    ]);
    expect(h.order).toEqual(["writability", "names", "create Fresh", "audit"]);
  });

  it("bulk, as Express: an item whose audit write fails is listed created AND failed, and its row stays (finding, reproduced)", async () => {
    const h = harness({ auditFails: true });
    const r = await h.bulk.execute({ actor: admin, companyId: C, items: [{ name: "Half", serviceChargeRate: 7 }] });
    expect(r.created.map((t) => t.name)).toEqual(["Half"]);
    expect(r.errors.map(({ index, name, error }) => ({ index, name, error }))).toEqual([{ index: 0, name: "Half", error: UNIT_TYPE_ITEM_FAILED }]);
    expect(h.rows.map((t) => t.name)).toEqual(["Half"]);
  });

  it("bulk: a failing create is listed failed and the batch goes on", async () => {
    const h = harness({ createFails: true });
    const r = await h.bulk.execute({ actor: admin, companyId: C, items: [{ name: "A" }, { name: "B" }] });
    expect(r.created).toEqual([]);
    expect(r.errors.map((e) => e.error)).toEqual([UNIT_TYPE_ITEM_FAILED, UNIT_TYPE_ITEM_FAILED]);
  });

  it("edit and delete: only a live Unit Type of the Company; delete marks it deleted and inactive, keeps its rate, removes nothing", async () => {
    const h = harness({ stored: [stored("t-a", "2+1"), stored("t-gone", "Gone", { isDeleted: true }), stored("t-other", "Other", { companyId: "c-2" })] });
    for (const id of ["t-gone", "t-other", "t-none"]) {
      expect(await refusal(h.update.execute({ actor: admin, companyId: C, unitTypeId: id, patch: { name: "x" } }))).toEqual({ code: "NOT_FOUND", status: 404, reason: null });
      expect(await refusal(h.remove.execute({ actor: admin, companyId: C, unitTypeId: id }))).toEqual({ code: "NOT_FOUND", status: 404, reason: null });
    }
    await h.remove.execute({ actor: manager, companyId: C, unitTypeId: "t-a" });
    expect(h.rows.find((t) => t.id === "t-a")).toMatchObject({ isDeleted: true, isActive: false, serviceChargeRate: 20 });
    expect(h.rows).toHaveLength(3);
    expect(h.audited).toEqual(["DELETE t-a"]);
    expect(await refusal(h.get.execute({ actor: admin, companyId: C, unitTypeId: "t-a" }))).toMatchObject({ code: "NOT_FOUND" });
  });

  it("list: page 1 and 50 a page by default; page and limit bounds checked for callers without the query schema", async () => {
    const h = harness({ stored: Array.from({ length: 60 }, (_, i) => stored(`t-${i}`, `T${String(i).padStart(2, "0")}`)) });
    expect(await h.list.execute({ actor: admin, companyId: C })).toHaveLength(50);
    expect(await h.list.execute({ actor: admin, companyId: C, page: 2 })).toHaveLength(10);
    for (const bad of [{ page: 0 }, { limit: 101 }, { limit: 0 }, { page: 1.5 }]) {
      expect(await refusal(h.list.execute({ actor: admin, companyId: C, ...bad }))).toMatchObject({ code: "BAD_PAGE", status: 400 });
    }
  });
});
