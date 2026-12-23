import { describe, expect, it } from "vitest";
import { UpdateBuilding, type BuildingEditAuditTrail, type BuildingEditRepository } from "./update-building";
import type { BuildingCompanyWritability } from "./building-access";
import { BuildingRuleError, buildingEditColumns, type BuildingEdit, type BuildingRecord } from "../domain/building";

/**
 * Issue #107 (B5): the edit rules live in the APPLICATION SERVICE, not only in the route. A job, an import or
 * a webhook calls this service without passing the HTTP guard chain or the request schema, so it checks
 * again: the actor is the Company's administrator, or one of its managers and the Building is in that
 * manager's scope; the edit carries a field; the Company is writable; the Building is live. Then the Express
 * handler's order: read, the head office and the pin refused before anything is saved, write, pin, THEN audit.
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager = { userId: "u-mgr", role: "MANAGER", companyId: C, managerBuildingIds: ["b-1"] };
const MOGADISHU = { latitude: 2.0371, longitude: 45.3438, accuracyM: 8 };

function harness(opts: { readOnly?: string | null; missing?: boolean; otherHead?: boolean; pinRefused?: boolean; auditFails?: boolean; country?: string | null } = {}) {
  const order: string[] = [];
  const written: Array<{ id: string; columns: Record<string, unknown> }> = [];
  const pinChecks: Array<{ country: string | null | undefined }> = [];
  const pins: Array<{ pin: unknown; scope?: string[] }> = [];
  const audited: Array<{ before: BuildingRecord; after: BuildingRecord; userId: string; change: unknown }> = [];
  const repo: BuildingEditRepository = {
    async findLive(companyId, buildingId) {
      order.push(`find ${companyId} ${buildingId}`);
      return opts.missing ? null : { id: buildingId, name: "Waberi Heights", isActive: true, country: opts.country === undefined ? "Somalia" : opts.country };
    },
    async hasOtherHeadOffice() {
      order.push("head-office");
      return Boolean(opts.otherHead);
    },
    async checkPin(_companyId, _pin, country) {
      order.push("check-pin");
      pinChecks.push({ country });
      if (opts.pinRefused) throw new BuildingRuleError("PIN_OUT_OF_COUNTRY", "outside Somalia", 400);
    },
    async update(buildingId, columns) {
      order.push("update");
      written.push({ id: buildingId, columns });
      return { id: buildingId, name: "Waberi Heights", isActive: true, ...columns };
    },
    async applyPin(_companyId, _buildingId, pin, scope) {
      order.push("pin");
      pins.push({ pin, scope });
      return { before: null, after: pin ? { latitude: pin.latitude, longitude: pin.longitude, accuracyM: pin.accuracyM ?? null } : null };
    },
  };
  const audit: BuildingEditAuditTrail = {
    async buildingUpdated(before, after, ctx, change) {
      order.push("audit");
      if (opts.auditFails) throw new Error("audit store down");
      audited.push({ before, after, userId: ctx.actor.userId, change });
    },
  };
  const writability: BuildingCompanyWritability = { async readOnlyReason() { order.push("writability"); return opts.readOnly ?? null; } };
  return { service: new UpdateBuilding(repo, audit, writability), order, written, pinChecks, pins, audited };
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

describe("#107 UpdateBuilding: the rules a job or an import obeys too", () => {
  it("an administrator edits a live Building: read, write, pin, then the audit row naming the fields sent", async () => {
    const h = harness();
    const edit: BuildingEdit = { notes: "repainted", city: "Hodan", pin: MOGADISHU };
    const row = await h.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit, sentFields: ["notes", "city", "pin", "ignored"] });
    expect(row).toMatchObject({ id: "b-9", notes: "repainted", city: "Hodan" });
    expect(h.written).toEqual([{ id: "b-9", columns: { city: "Hodan", notes: "repainted" } }]);
    expect(h.pins).toEqual([{ pin: MOGADISHU, scope: undefined }]);
    expect(h.audited).toHaveLength(1);
    expect(h.audited[0].change).toEqual({ updatedFields: ["notes", "city", "pin", "ignored"], pin: { before: null, after: MOGADISHU } });
    expect(h.order).toEqual(["writability", `find ${C} b-9`, "check-pin", "update", "pin", "audit"]);
  });

  it("without the keys sent, the audit names the edit's own keys; no pin in the edit touches no pin", async () => {
    const h = harness();
    await h.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: { notes: "x" } });
    expect(h.audited[0].change).toEqual({ updatedFields: ["notes"], pin: null });
    expect(h.order).toEqual(["writability", `find ${C} b-9`, "update", "audit"]);
  });

  it("a pin of null clears it without a country check; a manager's pin is bounded by his scope", async () => {
    const h = harness();
    await h.service.execute({ actor: manager, companyId: C, buildingId: "b-1", edit: { pin: null } });
    expect(h.pinChecks).toEqual([]);
    expect(h.pins).toEqual([{ pin: null, scope: ["b-1"] }]);
  });

  it("the pin is checked against the country the Building will have after the edit", async () => {
    const h = harness({ country: "Kenya" });
    await h.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: { pin: MOGADISHU } });
    await h.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: { country: "Somalia", pin: MOGADISHU } });
    expect(h.pinChecks).toEqual([{ country: "Kenya" }, { country: "Somalia" }]);
  });

  it("refuses a second head office and a refused pin BEFORE anything is saved", async () => {
    const head = harness({ otherHead: true });
    expect(await refusal(head.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: { isHeadOffice: true, notes: "x" } }))).toMatchObject({ code: "HEAD_OFFICE_TAKEN", status: 400, message: "Company already has a head office building" });
    expect(head.written).toEqual([]);
    const notHead = harness({ otherHead: true });
    await notHead.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: { isHeadOffice: false } });
    expect(notHead.order).not.toContain("head-office");

    const pin = harness({ pinRefused: true });
    expect(await refusal(pin.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: { notes: "x", pin: MOGADISHU } }))).toMatchObject({ code: "PIN_OUT_OF_COUNTRY", status: 400 });
    expect(pin.written).toEqual([]);
    expect(pin.audited).toEqual([]);
  });

  it("refuses an actor of another Company, a role that may not edit, and a manager outside his scope - before any read", async () => {
    for (const actor of [{ ...admin, companyId: "company-2" }, { ...admin, companyId: null }, { userId: "u-t", role: "TENANT", companyId: C }]) {
      const h = harness();
      expect(await refusal(h.service.execute({ actor, companyId: C, buildingId: "b-1", edit: { notes: "x" } }))).toMatchObject({ code: "NOT_PERMITTED", status: 403 });
      expect(h.order).toEqual([]);
    }
    const h = harness();
    expect(await refusal(h.service.execute({ actor: manager, companyId: C, buildingId: "b-other", edit: { notes: "x" } }))).toEqual({ code: "BUILDING_ACCESS_DENIED", status: 403, reason: null, message: "Building not in your assignments" });
    expect(h.order).toEqual([]);
  });

  it("refuses an empty edit, a read-only Company and a Building that is not live", async () => {
    const empty = harness();
    expect(await refusal(empty.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: {} }))).toMatchObject({ code: "EMPTY_EDIT", status: 400 });
    expect(empty.order).toEqual([]);
    const ro = harness({ readOnly: "COMPANY_DISABLED" });
    expect(await refusal(ro.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: { notes: "x" } }))).toEqual({ code: "COMPANY_READ_ONLY", status: 403, reason: "COMPANY_DISABLED", message: "Your company account is in read-only mode." });
    expect(ro.order).toEqual(["writability"]);
    const gone = harness({ missing: true });
    expect(await refusal(gone.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: { notes: "x" } }))).toMatchObject({ code: "NOT_FOUND", status: 404 });
    expect(gone.written).toEqual([]);
  });

  it("a failing audit write leaves the Building edited and fails the call (no transaction, as Express)", async () => {
    const h = harness({ auditFails: true });
    await expect(h.service.execute({ actor: admin, companyId: C, buildingId: "b-9", edit: { notes: "half" } })).rejects.toThrow("audit store down");
    expect(h.written).toHaveLength(1);
  });
});

describe("#107 buildingEditColumns: updateBuilding's patch, key for key", () => {
  it("writes only what the edit carries; the street to both columns, streetAddress winning; emails trimmed, a blank one not written", () => {
    expect(buildingEditColumns({ notes: "n" })).toEqual({ notes: "n" });
    expect(buildingEditColumns({ address: "Old", streetAddress: "New" })).toEqual({ address: "New", streetAddress: "New" });
    expect(buildingEditColumns({ address: "Old" })).toEqual({ address: "Old", streetAddress: "Old" });
    expect(buildingEditColumns({ email: " a@x.test ", managerEmail: "  m@x.test" })).toEqual({ email: "a@x.test", managerEmail: "m@x.test" });
    expect(buildingEditColumns({ email: undefined, code: undefined })).toEqual({});
    expect(buildingEditColumns({ pin: MOGADISHU })).toEqual({});
    expect(buildingEditColumns({ isActive: false, isHeadOffice: false, floors: 3, amenities: [] })).toEqual({ floors: 3, amenities: [], isActive: false, isHeadOffice: false });
  });
});
