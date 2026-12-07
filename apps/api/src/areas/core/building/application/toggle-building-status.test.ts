import { describe, expect, it } from "vitest";
import { ToggleBuildingStatus, type BuildingStatusAuditTrail, type BuildingStatusRepository } from "./toggle-building-status";
import type { BuildingCompanyWritability } from "./building-access";
import { BuildingRuleError, type BuildingRecord } from "../domain/building";

/**
 * Issue #107 (B4): the toggle rules live in the APPLICATION SERVICE, not only in the route. A job, an import
 * or a webhook calls this service without passing the HTTP guard chain, so it checks again: the actor is
 * the Company's administrator, or one of its managers and the Building is in that manager's scope; the
 * Company is writable; the Building is live. Then the Express handler's order: read, flip, THEN audit.
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager = { userId: "u-mgr", role: "MANAGER", companyId: C, managerBuildingIds: ["b-1"] };

function harness(opts: { readOnly?: string | null; missing?: boolean; isActive?: boolean; auditFails?: boolean } = {}) {
  const order: string[] = [];
  const set: Array<{ id: string; isActive: boolean }> = [];
  const audited: Array<{ before: BuildingRecord; after: BuildingRecord; companyId: string; userId: string }> = [];
  const repo: BuildingStatusRepository = {
    async findLive(companyId, buildingId) {
      order.push(`find ${companyId} ${buildingId}`);
      return opts.missing ? null : { id: buildingId, name: "Waberi Heights", isActive: opts.isActive ?? true };
    },
    async setActive(buildingId, isActive) {
      order.push("set");
      set.push({ id: buildingId, isActive });
      return { id: buildingId, name: "Waberi Heights", isActive };
    },
  };
  const audit: BuildingStatusAuditTrail = {
    async buildingStatusToggled(before, after, ctx) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push({ before, after, companyId: ctx.companyId, userId: ctx.actor.userId });
    },
  };
  const writability: BuildingCompanyWritability = { async readOnlyReason() { order.push("writability"); return opts.readOnly ?? null; } };
  return { service: new ToggleBuildingStatus(repo, audit, writability), order, set, audited };
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuildingRuleError) return { code: e.code, status: e.statusCode, reason: e.reason ?? null, message: e.message };
    throw e;
  }
  throw new Error("expected a refusal");
};

describe("#107 ToggleBuildingStatus: the rules a job or an import obeys too", () => {
  it("an administrator deactivates a live Building: read, flip, then the audit row with the row before and after", async () => {
    const h = harness();
    const row = await h.service.execute({ actor: admin, companyId: C, buildingId: "b-9" });
    expect(row.isActive).toBe(false);
    expect(h.set).toEqual([{ id: "b-9", isActive: false }]);
    expect(h.audited).toEqual([{ before: { id: "b-9", name: "Waberi Heights", isActive: true }, after: { id: "b-9", name: "Waberi Heights", isActive: false }, companyId: C, userId: "u-admin" }]);
    expect(h.order).toEqual(["writability", `find ${C} b-9`, "set", "audit"]);
  });

  it("an inactive Building is activated", async () => {
    const h = harness({ isActive: false });
    expect((await h.service.execute({ actor: admin, companyId: C, buildingId: "b-9" })).isActive).toBe(true);
    expect(h.set).toEqual([{ id: "b-9", isActive: true }]);
  });

  it("a manager toggles a Building in scope", async () => {
    const h = harness();
    await h.service.execute({ actor: manager, companyId: C, buildingId: "b-1" });
    expect(h.set).toEqual([{ id: "b-1", isActive: false }]);
  });

  it("a manager is refused a Building outside scope with the handler's own words, before anything is read", async () => {
    const h = harness();
    expect(await refusal(h.service.execute({ actor: manager, companyId: C, buildingId: "b-2" }))).toEqual({ code: "BUILDING_ACCESS_DENIED", status: 403, reason: null, message: "Building not in your assignments" });
    expect(h.order).toEqual([]);
  });

  it("a manager with no scope at all (a caller that passed no route) is refused the same way", async () => {
    const h = harness();
    const { managerBuildingIds: _none, ...unscoped } = manager;
    expect((await refusal(h.service.execute({ actor: unscoped, companyId: C, buildingId: "b-1" }))).code).toBe("BUILDING_ACCESS_DENIED");
  });

  it("refuses an actor of another Company, and every role but ADMIN and MANAGER", async () => {
    for (const actor of [{ ...admin, companyId: "company-2" }, { ...admin, companyId: null }, { ...admin, role: "TENANT" }, { ...admin, role: "GLOBAL_ADMIN" }, { ...admin, role: "PROPERTY_OWNER" }]) {
      const h = harness();
      expect(await refusal(h.service.execute({ actor, companyId: C, buildingId: "b-1" }))).toMatchObject({ code: "NOT_PERMITTED", status: 403 });
      expect(h.order).toEqual([]);
    }
  });

  it("refuses a read-only Company, naming why, before anything is read", async () => {
    const h = harness({ readOnly: "MEMBERSHIP_EXPIRED" });
    expect(await refusal(h.service.execute({ actor: admin, companyId: C, buildingId: "b-1" }))).toMatchObject({ code: "COMPANY_READ_ONLY", status: 403, reason: "MEMBERSHIP_EXPIRED" });
    expect(h.order).toEqual(["writability"]);
  });

  it("refuses a Building that is not live in the Company: 404, nothing written", async () => {
    const h = harness({ missing: true });
    expect(await refusal(h.service.execute({ actor: admin, companyId: C, buildingId: "b-1" }))).toMatchObject({ code: "NOT_FOUND", status: 404 });
    expect(h.set).toEqual([]);
    expect(h.audited).toEqual([]);
  });

  it("a failing audit write leaves the Building toggled and fails the call (no transaction, as the Express handler)", async () => {
    const h = harness({ auditFails: true });
    await expect(h.service.execute({ actor: admin, companyId: C, buildingId: "b-1" })).rejects.toThrow("audit store down");
    expect(h.set).toEqual([{ id: "b-1", isActive: false }]);
    expect(h.order).toEqual(["writability", `find ${C} b-1`, "set", "audit"]);
  });
});
