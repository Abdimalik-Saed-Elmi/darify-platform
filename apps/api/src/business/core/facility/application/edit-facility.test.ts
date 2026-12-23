import { describe, expect, it } from "vitest";
import { DeleteFacility, UpdateFacility, type FacilityEditAuditTrail, type FacilityEditor, type FacilityPatch } from "./edit-facility";
import type { CompanyWritability } from "./create-facility";
import { FacilityRuleError, type FacilityRecord } from "../domain/facility";

/**
 * Issue #104: the edit and delete rules live in the APPLICATION SERVICE, not only in the route, as
 * CreateFacility's do (#103). A job, an import or a webhook calls these without the HTTP guard chain, so
 * each service checks again: the actor is the Company's administrator, or one of its managers with a
 * building in scope; the Company is writable; the Facility is a live one of THAT Company; and, on edit,
 * the name is present after trimming and at most 200 characters (#117).
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager = { userId: "u-mgr", role: "MANAGER", companyId: C, managerBuildingIds: ["b-1"] };
const at = new Date("2026-12-06T09:00:00.000Z");
const stored: FacilityRecord = { id: "f-1", name: "Pool", description: null, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, companyId: C };

function harness(opts: { readOnly?: string | null; missing?: boolean; duplicate?: boolean; auditFails?: boolean } = {}) {
  const order: string[] = [];
  const patches: Array<{ id: string; patch: FacilityPatch }> = [];
  const deleted: string[] = [];
  const audited: unknown[] = [];
  const repo: FacilityEditor = {
    async findLive(companyId, facilityId) {
      order.push(`find ${companyId} ${facilityId}`);
      return opts.missing ? null : stored;
    },
    async update(facilityId, patch) {
      order.push("update");
      if (opts.duplicate) throw new FacilityRuleError("DUPLICATE_NAME", "A facility with this name already exists for your company.", 409);
      patches.push({ id: facilityId, patch });
      return { ...stored, ...patch };
    },
    async softDelete(facilityId) {
      order.push("softDelete");
      deleted.push(facilityId);
    },
  };
  const audit: FacilityEditAuditTrail = {
    async facilityUpdated(before, after, facilityId, ctx) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push({ action: "UPDATE", before, after, facilityId, companyId: ctx.companyId });
    },
    async facilityDeleted(before, facilityId, ctx) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push({ action: "DELETE", before, facilityId, companyId: ctx.companyId });
    },
  };
  const writability: CompanyWritability = { async readOnlyReason() { order.push("writability"); return opts.readOnly ?? null; } };
  return { update: new UpdateFacility(repo, audit, writability), remove: new DeleteFacility(repo, audit, writability), order, patches, deleted, audited };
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

const OTHERS = [
  { ...admin, role: "TENANT" },
  { ...admin, role: "PROPERTY_OWNER" },
  { ...admin, role: "GLOBAL_ADMIN", companyId: null },
  { ...admin, role: "UTILITY_ADMIN" },
  { ...admin, companyId: "company-2" },
  { ...admin, companyId: null },
  { ...manager, managerBuildingIds: [] },
];

describe("#104 UpdateFacility: the rules a job or an import obeys too", () => {
  it("an administrator edits a live Facility of the Company: name trimmed, then the audit row with the row before and after", async () => {
    const h = harness();
    const row = await h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { name: "  Steam Room  ", isActive: false } });
    expect(h.patches).toEqual([{ id: "f-1", patch: { name: "Steam Room", isActive: false } }]);
    expect(row.name).toBe("Steam Room");
    expect(h.audited).toEqual([{ action: "UPDATE", before: stored, after: row, facilityId: "f-1", companyId: C }]);
    expect(h.order).toEqual(["writability", `find ${C} f-1`, "update", "audit"]);
  });

  it("a description is trimmed; a blank or null one is not written at all (the request schema's optionalTrimmed), so it is never cleared", async () => {
    const h = harness();
    await h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { description: "  closed for works  " } });
    await h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { description: "   ", isActive: true } });
    await h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { description: null, isActive: true } });
    expect(h.patches.map((p) => p.patch)).toEqual([{ description: "closed for works" }, { isActive: true }, { isActive: true }]);
  });

  it("a manager with a building in scope may edit", async () => {
    expect((await harness().update.execute({ actor: manager, companyId: C, facilityId: "f-1", patch: { name: "Gym" } })).name).toBe("Gym");
  });

  it("refuses every other actor before reading or writing anything", async () => {
    for (const actor of OTHERS) {
      const h = harness();
      expect(await refusal(h.update.execute({ actor, companyId: C, facilityId: "f-1", patch: { name: "Gym" } })), JSON.stringify(actor)).toEqual({ code: "NOT_PERMITTED", status: 403, reason: null });
      expect(h.order).toEqual([]);
    }
  });

  it("refuses a read-only Company, naming why, and writes nothing", async () => {
    const h = harness({ readOnly: "COMPANY_DISABLED" });
    expect(await refusal(h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { name: "Gym" } }))).toEqual({ code: "COMPANY_READ_ONLY", status: 403, reason: "COMPANY_DISABLED" });
    expect(h.order).toEqual(["writability"]);
  });

  it("refuses an empty edit (the request schema's 'At least one field is required')", async () => {
    const h = harness();
    expect(await refusal(h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: {} }))).toEqual({ code: "EMPTY_PATCH", status: 400, reason: null });
    expect(h.patches).toEqual([]);
  });

  it("#117 holds on edit: over 200 characters after trimming is refused, exactly 200 is accepted, blank is refused - before any write", async () => {
    const h = harness();
    expect(await refusal(h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { name: "x".repeat(201) } }))).toEqual({ code: "NAME_TOO_LONG", status: 400, reason: null });
    expect(await refusal(h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { name: "  " } }))).toEqual({ code: "NAME_REQUIRED", status: 400, reason: null });
    expect(h.patches).toEqual([]);
    expect((await h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { name: ` ${"x".repeat(200)} ` } })).name).toHaveLength(200);
  });

  it("a Facility that is not a live one of the Company is 404, with nothing written", async () => {
    const h = harness({ missing: true });
    expect(await refusal(h.update.execute({ actor: admin, companyId: C, facilityId: "f-9", patch: { name: "Gym" } }))).toEqual({ code: "NOT_FOUND", status: 404, reason: null });
    expect(h.order).toEqual(["writability", `find ${C} f-9`]);
  });

  it("a duplicate name is the repository's refusal, passed through with no audit row", async () => {
    const h = harness({ duplicate: true });
    expect(await refusal(h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { name: "Gym" } }))).toEqual({ code: "DUPLICATE_NAME", status: 409, reason: null });
    expect(h.audited).toEqual([]);
  });

  it("a failing audit write fails the call AFTER the change is stored - no transaction, as Express did", async () => {
    const h = harness({ auditFails: true });
    await expect(h.update.execute({ actor: admin, companyId: C, facilityId: "f-1", patch: { name: "Half" } })).rejects.toThrow("audit store down");
    expect(h.patches).toHaveLength(1);
  });
});

describe("#104 DeleteFacility: a soft delete, never a removal", () => {
  it("marks the live Facility deleted, then writes the audit row with the row as it was", async () => {
    const h = harness();
    await h.remove.execute({ actor: admin, companyId: C, facilityId: "f-1" });
    expect(h.deleted).toEqual(["f-1"]);
    expect(h.audited).toEqual([{ action: "DELETE", before: stored, facilityId: "f-1", companyId: C }]);
    expect(h.order).toEqual(["writability", `find ${C} f-1`, "softDelete", "audit"]);
  });

  it("refuses every other actor, and a read-only Company, before anything is written", async () => {
    for (const actor of OTHERS) {
      const h = harness();
      expect(await refusal(h.remove.execute({ actor, companyId: C, facilityId: "f-1" })), JSON.stringify(actor)).toEqual({ code: "NOT_PERMITTED", status: 403, reason: null });
      expect(h.order).toEqual([]);
    }
    const h = harness({ readOnly: "MEMBERSHIP_EXPIRED" });
    expect(await refusal(h.remove.execute({ actor: manager, companyId: C, facilityId: "f-1" }))).toEqual({ code: "COMPANY_READ_ONLY", status: 403, reason: "MEMBERSHIP_EXPIRED" });
    expect(h.deleted).toEqual([]);
  });

  it("an absent or already deleted Facility is 404", async () => {
    const h = harness({ missing: true });
    expect(await refusal(h.remove.execute({ actor: admin, companyId: C, facilityId: "f-1" }))).toEqual({ code: "NOT_FOUND", status: 404, reason: null });
    expect(h.deleted).toEqual([]);
  });

  it("a failing audit write fails the call AFTER the row is marked deleted", async () => {
    const h = harness({ auditFails: true });
    await expect(h.remove.execute({ actor: admin, companyId: C, facilityId: "f-1" })).rejects.toThrow("audit store down");
    expect(h.deleted).toEqual(["f-1"]);
  });
});
