import { describe, expect, it } from "vitest";
import { BulkCreateFacilities, FACILITY_BULK_MAX } from "./bulk-create-facilities";
import type { CompanyWritability, FacilityAuditTrail, FacilityRepository } from "./create-facility";
import { FacilityRuleError, type FacilityRecord, type NewFacility } from "../domain/facility";

/**
 * Issue #104: the bulk create rules live in the APPLICATION SERVICE, not only in the route - the same
 * rules as one create (#103), checked again for a job, an import or a webhook that passes no guard chain:
 * the actor is the Company's administrator, or one of its managers with a building in scope; the Company
 * is writable; there is at least one item and at most 50; every name is present after trimming and at most
 * 200 characters (#117). All the rows are written together or none is (the repository's transaction), and
 * ONE audit row records the batch after it.
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager = { userId: "u-mgr", role: "MANAGER", companyId: C, managerBuildingIds: ["b-1"] };
const at = new Date("2026-12-07T09:00:00.000Z");

function harness(opts: { readOnly?: string | null; duplicate?: boolean; auditFails?: boolean } = {}) {
  const batches: NewFacility[][] = [];
  const audited: Array<{ facilities: FacilityRecord[]; companyId: string }> = [];
  const order: string[] = [];
  const repo: FacilityRepository = {
    async create() {
      throw new Error("bulk create must not create one row at a time outside the batch");
    },
    async createMany(inputs) {
      order.push("createMany");
      if (opts.duplicate) throw new FacilityRuleError("DUPLICATE_NAME", "One or more facility names already exist for your company. Remove duplicates and try again.", 409);
      batches.push(inputs);
      return inputs.map((input, i) => ({ id: `f-${i + 1}`, name: input.name, description: input.description, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, companyId: input.companyId }));
    },
  };
  const audit: FacilityAuditTrail = {
    async facilityCreated() {
      throw new Error("bulk create writes one batch audit row, not one per facility");
    },
    async facilitiesBulkCreated(facilities, ctx) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push({ facilities, companyId: ctx.companyId });
    },
  };
  const writability: CompanyWritability = { async readOnlyReason() { order.push("writability"); return opts.readOnly ?? null; } };
  return { service: new BulkCreateFacilities(repo, audit, writability), batches, audited, order };
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof FacilityRuleError) return { code: e.code, status: e.statusCode, reason: e.reason ?? null };
    throw e;
  }
  throw new Error("expected a refusal");
};

describe("#104 BulkCreateFacilities: the rules a job or an import obeys too", () => {
  it("an administrator creates the batch in order: trimmed names, blank descriptions stored null, then one audit row", async () => {
    const h = harness();
    const rows = await h.service.execute({ actor: admin, companyId: C, items: [{ name: "  Gym  ", description: "  open 6-22 " }, { name: "Pool", description: "   " }, { name: "Sauna" }] });
    expect(h.batches).toEqual([[
      { companyId: C, name: "Gym", description: "open 6-22" },
      { companyId: C, name: "Pool", description: null },
      { companyId: C, name: "Sauna", description: null },
    ]]);
    expect(rows.map((r) => r.name)).toEqual(["Gym", "Pool", "Sauna"]);
    expect(h.audited).toEqual([{ facilities: rows, companyId: C }]);
    expect(h.order).toEqual(["writability", "createMany", "audit"]);
  });

  it("a manager with a building in scope may; a manager with none may not", async () => {
    expect(await harness().service.execute({ actor: manager, companyId: C, items: [{ name: "Gym" }] })).toHaveLength(1);
    const h = harness();
    expect(await refusal(h.service.execute({ actor: { ...manager, managerBuildingIds: [] }, companyId: C, items: [{ name: "Gym" }] }))).toEqual({ code: "NOT_PERMITTED", status: 403, reason: null });
    expect(h.order).toEqual([]);
  });

  it("refuses every other role, and an actor of another Company, before writing anything", async () => {
    for (const actor of [
      { ...admin, role: "TENANT" },
      { ...admin, role: "PROPERTY_OWNER" },
      { ...admin, role: "GLOBAL_ADMIN", companyId: null },
      { ...admin, role: "UTILITY_ADMIN" },
      { ...admin, companyId: "company-2" },
      { ...admin, companyId: null },
    ]) {
      const h = harness();
      expect(await refusal(h.service.execute({ actor, companyId: C, items: [{ name: "Gym" }] })), JSON.stringify(actor)).toEqual({ code: "NOT_PERMITTED", status: 403, reason: null });
      expect(h.order).toEqual([]);
    }
  });

  it("refuses a read-only Company, naming why, and writes nothing", async () => {
    const h = harness({ readOnly: "COMPANY_DISABLED" });
    expect(await refusal(h.service.execute({ actor: admin, companyId: C, items: [{ name: "Gym" }] }))).toEqual({ code: "COMPANY_READ_ONLY", status: 403, reason: "COMPANY_DISABLED" });
    expect(h.order).toEqual(["writability"]);
  });

  it("an empty batch and a batch over 50 are refused before anything is written", async () => {
    expect(FACILITY_BULK_MAX).toBe(50);
    for (const items of [[], Array.from({ length: 51 }, (_, i) => ({ name: `F${i}` }))]) {
      const h = harness();
      expect(await refusal(h.service.execute({ actor: admin, companyId: C, items }))).toEqual({ code: "BATCH_SIZE", status: 400, reason: null });
      expect(h.batches).toEqual([]);
    }
    expect(await harness().service.execute({ actor: admin, companyId: C, items: Array.from({ length: 50 }, (_, i) => ({ name: `F${i}` })) })).toHaveLength(50);
  });

  it("#117: one name over 200 characters, or one blank name, refuses the whole batch and writes nothing", async () => {
    const over = harness();
    expect(await refusal(over.service.execute({ actor: admin, companyId: C, items: [{ name: "ok" }, { name: "x".repeat(201) }] }))).toEqual({ code: "NAME_TOO_LONG", status: 400, reason: null });
    expect(over.batches).toEqual([]);
    const blank = harness();
    expect(await refusal(blank.service.execute({ actor: admin, companyId: C, items: [{ name: "   " }] }))).toEqual({ code: "NAME_REQUIRED", status: 400, reason: null });
    expect(blank.batches).toEqual([]);
    expect((await harness().service.execute({ actor: admin, companyId: C, items: [{ name: ` ${"x".repeat(200)} ` }] }))[0].name).toHaveLength(200);
  });

  it("a duplicate name is the repository's refusal, passed through with no audit row", async () => {
    const h = harness({ duplicate: true });
    expect(await refusal(h.service.execute({ actor: admin, companyId: C, items: [{ name: "Pool" }] }))).toEqual({ code: "DUPLICATE_NAME", status: 409, reason: null });
    expect(h.audited).toEqual([]);
  });

  it("a failing audit write fails the call AFTER the batch exists - no transaction around the audit, as Express did", async () => {
    const h = harness({ auditFails: true });
    await expect(h.service.execute({ actor: admin, companyId: C, items: [{ name: "Half" }] })).rejects.toThrow("audit store down");
    expect(h.batches).toHaveLength(1);
  });
});
