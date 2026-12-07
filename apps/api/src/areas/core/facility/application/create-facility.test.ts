import { describe, expect, it } from "vitest";
import { CreateFacility, type CompanyWritability, type FacilityAuditTrail, type FacilityRepository } from "./create-facility";
import { FacilityRuleError, type FacilityRecord, type NewFacility } from "../domain/facility";

/**
 * Issue #103: the facility create rules live in the APPLICATION SERVICE, not only in the route. A job, an
 * import or a webhook calls this service without passing the HTTP guard chain, so the service checks
 * again: the actor is the Company's administrator, or one of its managers with a building in scope; the
 * Company is writable; the name is present after trimming and at most 200 characters (#117).
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager = { userId: "u-mgr", role: "MANAGER", companyId: C, managerBuildingIds: ["b-1"] };

function harness(opts: { readOnly?: string | null; duplicate?: boolean; auditFails?: boolean } = {}) {
  const created: NewFacility[] = [];
  const audited: Array<{ facility: FacilityRecord; companyId: string }> = [];
  const order: string[] = [];
  const repo: FacilityRepository = {
    async create(input) {
      order.push("create");
      if (opts.duplicate) throw new FacilityRuleError("DUPLICATE_NAME", "A facility with this name already exists for your company.", 409);
      created.push(input);
      const at = new Date("2026-12-06T09:00:00.000Z");
      return { id: "f-1", name: input.name, description: input.description, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, companyId: input.companyId };
    },
    async createMany() {
      throw new Error("one create never writes a batch");
    },
  };
  const audit: FacilityAuditTrail = {
    async facilityCreated(facility, ctx) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push({ facility, companyId: ctx.companyId });
    },
    async facilitiesBulkCreated() {
      throw new Error("one create never audits a batch");
    },
  };
  const writability: CompanyWritability = { async readOnlyReason() { order.push("writability"); return opts.readOnly ?? null; } };
  return { service: new CreateFacility(repo, audit, writability), created, audited, order };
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

describe("#103 CreateFacility: the rules a job or an import obeys too", () => {
  it("an administrator of the Company creates it: trimmed name, blank description stored null, then the audit row", async () => {
    const h = harness();
    const row = await h.service.execute({ actor: admin, companyId: C, name: "  Rooftop Gym  ", description: "   " });
    expect(h.created).toEqual([{ companyId: C, name: "Rooftop Gym", description: null }]);
    expect(row.name).toBe("Rooftop Gym");
    expect(h.audited).toEqual([{ facility: row, companyId: C }]);
    expect(h.order).toEqual(["writability", "create", "audit"]);
  });

  it("a manager with a building in scope may create it; a manager with none may not", async () => {
    expect((await harness().service.execute({ actor: manager, companyId: C, name: "Gym" })).name).toBe("Gym");
    const h = harness();
    expect(await refusal(h.service.execute({ actor: { ...manager, managerBuildingIds: [] }, companyId: C, name: "Gym" }))).toEqual({ code: "NOT_PERMITTED", status: 403, reason: null });
    expect(h.created).toEqual([]);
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
      expect(await refusal(h.service.execute({ actor, companyId: C, name: "Gym" })), JSON.stringify(actor)).toEqual({ code: "NOT_PERMITTED", status: 403, reason: null });
      expect(h.order).toEqual([]);
    }
  });

  it("refuses a read-only Company, naming why, and writes nothing", async () => {
    const h = harness({ readOnly: "MEMBERSHIP_EXPIRED" });
    expect(await refusal(h.service.execute({ actor: admin, companyId: C, name: "Gym" }))).toEqual({ code: "COMPANY_READ_ONLY", status: 403, reason: "MEMBERSHIP_EXPIRED" });
    expect(h.order).toEqual(["writability"]);
  });

  it("#117: a name over 200 characters after trimming is refused; exactly 200 is accepted; blank is refused", async () => {
    expect(await refusal(harness().service.execute({ actor: admin, companyId: C, name: "x".repeat(201) }))).toEqual({ code: "NAME_TOO_LONG", status: 400, reason: null });
    expect((await harness().service.execute({ actor: admin, companyId: C, name: ` ${"x".repeat(200)} ` })).name).toHaveLength(200);
    expect(await refusal(harness().service.execute({ actor: admin, companyId: C, name: "   " }))).toEqual({ code: "NAME_REQUIRED", status: 400, reason: null });
  });

  it("a duplicate name is the repository's refusal, passed through with no audit row", async () => {
    const h = harness({ duplicate: true });
    expect(await refusal(h.service.execute({ actor: admin, companyId: C, name: "Pool" }))).toEqual({ code: "DUPLICATE_NAME", status: 409, reason: null });
    expect(h.audited).toEqual([]);
  });

  it("a failing audit write fails the call AFTER the row exists - no transaction, as Express did (pinned by the write comparator)", async () => {
    const h = harness({ auditFails: true });
    await expect(h.service.execute({ actor: admin, companyId: C, name: "Half" })).rejects.toThrow("audit store down");
    expect(h.created).toHaveLength(1);
  });
});
