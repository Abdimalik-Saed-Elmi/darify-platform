import { describe, expect, it } from "vitest";
import { DeleteBuilding, type BuildingDeletionAuditTrail, type BuildingDeletionRepository, type BuildingPmDependents } from "./delete-building";
import type { BuildingCompanyWritability } from "./building-access";
import { BuildingHasDependenciesError, BuildingRuleError, type BuildingDependencies } from "../domain/building";

/**
 * Issue #107 (B6): the delete rules live in the APPLICATION SERVICE, not only in the route. A job, an import
 * or a webhook calls this service without passing the HTTP guard chain, so it checks again: the actor is the
 * Company's administrator, or one of its managers and the Building is in that manager's scope; the Company
 * is writable; the Building is live; nothing stands on it. Then the Express handler's order: soft-delete
 * (its Property and Address flagged with it), THEN audit. Nothing is hard-deleted.
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager = { userId: "u-mgr", role: "MANAGER", companyId: C, managerBuildingIds: ["b-1"] };
const NONE: BuildingDependencies = { staffAssignments: 0, units: 0, maintenanceRequests: 0 };

function harness(opts: { readOnly?: string | null; missing?: boolean; deps?: BuildingDependencies; auditFails?: boolean } = {}) {
  const order: string[] = [];
  const deleted: string[] = [];
  const audited: Array<{ id: string; companyId: string; userId: string }> = [];
  const repo: BuildingDeletionRepository = {
    async findLive(companyId, buildingId) {
      order.push(`find ${companyId} ${buildingId}`);
      return opts.missing ? null : { id: buildingId, name: "Shuttered", isActive: true };
    },
    async countLiveUnits(buildingId) {
      order.push(`count ${buildingId}`);
      return (opts.deps ?? NONE).units;
    },
    async softDelete(buildingId) {
      order.push("soft-delete");
      deleted.push(buildingId);
    },
  };
  const audit: BuildingDeletionAuditTrail = {
    async buildingDeleted(before, ctx) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push({ id: before.id, companyId: ctx.companyId, userId: ctx.actor.userId });
    },
  };
  const writability: BuildingCompanyWritability = { async readOnlyReason() { order.push("writability"); return opts.readOnly ?? null; } };
  const pm: BuildingPmDependents = {
    async count() {
      const d = opts.deps ?? NONE;
      return { staffAssignments: d.staffAssignments, maintenanceRequests: d.maintenanceRequests };
    },
  };
  return { service: new DeleteBuilding(repo, audit, writability, pm), order, deleted, audited };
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

describe("#107 DeleteBuilding: the rules a job or an import obeys too", () => {
  it("an administrator deletes a live Building with nothing on it: read, count, soft-delete, then the audit row", async () => {
    const h = harness();
    const before = await h.service.execute({ actor: admin, companyId: C, buildingId: "b-9" });
    expect(before).toEqual({ id: "b-9", name: "Shuttered", isActive: true });
    expect(h.deleted).toEqual(["b-9"]);
    expect(h.audited).toEqual([{ id: "b-9", companyId: C, userId: "u-admin" }]);
    expect(h.order).toEqual(["writability", `find ${C} b-9`, "count b-9", "soft-delete", "audit"]);
  });

  it("refuses while anything stands on it, with the counts, and writes nothing", async () => {
    for (const deps of [{ ...NONE, staffAssignments: 1 }, { ...NONE, units: 3 }, { ...NONE, maintenanceRequests: 2 }]) {
      const h = harness({ deps });
      let caught: unknown;
      await h.service.execute({ actor: admin, companyId: C, buildingId: "b-9" }).catch((e) => (caught = e));
      expect(caught).toBeInstanceOf(BuildingHasDependenciesError);
      expect((caught as BuildingHasDependenciesError).dependencies).toEqual(deps);
      expect((caught as BuildingHasDependenciesError).statusCode).toBe(400);
      expect(h.deleted).toEqual([]);
      expect(h.audited).toEqual([]);
    }
  });

  it("a manager is refused a Building outside scope before anything is read", async () => {
    const h = harness();
    expect(await refusal(h.service.execute({ actor: manager, companyId: C, buildingId: "b-2" }))).toMatchObject({ code: "BUILDING_ACCESS_DENIED", status: 403 });
    expect(h.order).toEqual([]);
  });

  it("a manager's own Building passes the permission check and meets the dependency rule like anyone's", async () => {
    const h = harness({ deps: { ...NONE, staffAssignments: 1 } });
    expect((await refusal(h.service.execute({ actor: manager, companyId: C, buildingId: "b-1" }))).code).toBe("HAS_DEPENDENCIES");
  });

  it("refuses an actor of another Company, and every role but ADMIN and MANAGER", async () => {
    for (const actor of [{ ...admin, companyId: "company-2" }, { ...admin, companyId: null }, { ...admin, role: "TENANT" }, { ...admin, role: "GLOBAL_ADMIN" }]) {
      const h = harness();
      expect(await refusal(h.service.execute({ actor, companyId: C, buildingId: "b-1" }))).toMatchObject({ code: "NOT_PERMITTED", status: 403 });
      expect(h.order).toEqual([]);
    }
  });

  it("refuses a read-only Company, naming why, before anything is read", async () => {
    const h = harness({ readOnly: "COMPANY_DISABLED" });
    expect(await refusal(h.service.execute({ actor: admin, companyId: C, buildingId: "b-1" }))).toMatchObject({ code: "COMPANY_READ_ONLY", status: 403, reason: "COMPANY_DISABLED" });
    expect(h.order).toEqual(["writability"]);
  });

  it("refuses a Building that is not live in the Company: 404, nothing counted or written", async () => {
    const h = harness({ missing: true });
    expect(await refusal(h.service.execute({ actor: admin, companyId: C, buildingId: "b-1" }))).toMatchObject({ code: "NOT_FOUND", status: 404 });
    expect(h.order).toEqual(["writability", `find ${C} b-1`]);
  });

  it("a failing audit write leaves the Building deleted and fails the call (no transaction, as the Express handler)", async () => {
    const h = harness({ auditFails: true });
    await expect(h.service.execute({ actor: admin, companyId: C, buildingId: "b-1" })).rejects.toThrow("audit store down");
    expect(h.deleted).toEqual(["b-1"]);
  });
});
