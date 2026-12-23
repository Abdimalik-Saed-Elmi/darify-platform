import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

/**
 * The Entitlement store's one writer (ADR-043; ADR-027; R7-SW-1 default (a)), and layer 2's writer,
 * on the in-memory client standing in for the global prisma.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { companyCurrentUse, describeCompanyEntitlements, EntitlementRuleError, setEntitlement } from "./entitlement.service";
import { listCompanyModuleAccess, ModuleAccessRuleError, setUserModuleAccess, userMayEnter } from "./user-module-access.service";

const C = "665f0000000000000000c001";
const STAFF = { userId: "665f0000000000000000a0ff", role: "GLOBAL_ADMIN" };
const ADMIN = "665f0000000000000000a001";
const MANAGER = "665f0000000000000000a002";
const TENANT = "665f0000000000000000a003";

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD" });
  h.db.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ayan", email: "a@x.test", isDeleted: false });
  h.db.seed("user", { id: MANAGER, companyId: C, role: "MANAGER", name: "Bile", email: "b@x.test", isDeleted: false });
  h.db.seed("user", { id: TENANT, companyId: C, role: "TENANT", name: "Cali", email: "c@x.test", isDeleted: false });
});

const set = (over: Partial<Parameters<typeof setEntitlement>[0]> = {}) =>
  setEntitlement({ companyId: C, capability: "assoc", status: "active", reason: "Signed for associations", actor: STAFF, ...over });

describe("setEntitlement: platform staff only, Phase 0 statuses only, every change logged", () => {
  it("creates the Entitlement and its first EntitlementChange together, with actor, reason and payment ref", async () => {
    const out = await set({ paymentRef: "INV-2026-0042", source: "plan" });
    expect(out.currentUse.use).toBe("full");
    expect(h.db.all("entitlement")).toEqual([expect.objectContaining({ companyId: C, capability: "assoc", status: "active", source: "plan", endsOn: null })]);
    expect(h.db.all("entitlementChange")).toEqual([
      expect.objectContaining({ entitlementId: out.entitlement.id, capability: "assoc", fromStatus: null, toStatus: "active", fromSource: null, toSource: "plan", actorUserId: STAFF.userId, reason: "Signed for associations", paymentRef: "INV-2026-0042" }),
    ]);
  });

  it("a change appends a second row with the before and after; earlier rows are untouched", async () => {
    await set();
    const first = JSON.stringify(h.db.all("entitlementChange")[0]);
    await set({ status: "suspended", reason: "Contract ended" });
    const changes = h.db.all("entitlementChange");
    expect(changes).toHaveLength(2);
    expect(JSON.stringify(changes[0])).toBe(first);
    expect(changes[1]).toMatchObject({ fromStatus: "active", toStatus: "suspended", fromSource: "manual_override", toSource: "manual_override", reason: "Contract ended" });
    expect((await companyCurrentUse(C, "assoc")).use).toBe("none");
    expect(h.db.all("entitlement")).toHaveLength(1);
  });

  it("refuses the withdrawn read_only status outright: it cannot be set again", async () => {
    // The owner withdrew it as a company-facing state (PLATFORM.md section 4). Switching a module
    // off is `suspended`, which is a decision with a reason and a name against it.
    await set();
    await expect(setEntitlement({ companyId: C, capability: "assoc", status: "read_only" as never, reason: "Wind-down", actor: STAFF }))
      .rejects.toMatchObject({ code: "STATUS_NOT_WRITABLE_IN_PHASE_0" });
    expect(h.db.all("entitlement")[0].status).toBe("active");
    expect(h.db.all("entitlementChange")).toHaveLength(1);
  });

  it("refuses a Company admin (ADR-027: a Company admin can't flip a switch), and writes nothing", async () => {
    await expect(set({ actor: { userId: ADMIN, role: "ADMIN" } })).rejects.toMatchObject({ code: "ACTOR_NOT_PLATFORM_STAFF", statusCode: 403 });
    expect(h.db.all("entitlement")).toEqual([]);
    expect(h.db.all("entitlementChange")).toEqual([]);
  });

  it("refuses the statuses Phase 0 does not write, unknown capabilities and sources, and an empty reason - but pm is settable since 20:30", async () => {
    // `suspended` left this list on 16 November 2026: off is now one of the two states a person may
    // set, because a company has to be switchable off by somebody.
    for (const status of ["trial", "past_due", "archived", "read_only", "bogus"]) await expect(set({ status })).rejects.toMatchObject({ code: "STATUS_NOT_WRITABLE_IN_PHASE_0" });
    await expect(set({ capability: "pm", status: "bogus" })).rejects.toMatchObject({ code: "STATUS_NOT_WRITABLE_IN_PHASE_0" });
    await expect(set({ capability: "Premium plan" })).rejects.toMatchObject({ code: "UNKNOWN_CAPABILITY" });
    await expect(set({ source: "promo" })).rejects.toMatchObject({ code: "UNKNOWN_SOURCE" });
    await expect(set({ reason: "   " })).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    await expect(set({ companyId: "665f0000000000000000c0ff" })).rejects.toMatchObject({ code: "COMPANY_NOT_FOUND" });
    await set();
    await expect(set()).rejects.toMatchObject({ code: "NO_CHANGE" });
    expect(h.db.all("entitlementChange")).toHaveLength(1);
  });

  /*
   * `pm` LEFT THE REFUSAL LIST ON 16 NOVEMBER 2026, 20:30, the same way `suspended` left it that
   * morning. It was refused with CAPABILITY_NOT_SWITCHED under ADR-027; the owner bought the Property
   * Management write gate that evening - "A line I invented does not get to beat a measurement" - and
   * a gate nobody can switch off can never fire. So the one writer has to be able to write pm, and
   * this is the test that says it may.
   *
   * It is a test of its own rather than a line in the refusal sweep above, because writing pm
   * succeeds, and a successful write in a test that counts rows changes what that test counts. The
   * first attempt put it there and the change-log count went from 1 to 2.
   */
  it("writes pm, which is how Property Management is switched off at all - a decision, with a reason and a name", async () => {
    const off = await set({ capability: "pm", status: "suspended", reason: "An association-only company: PM was never sold to them" });
    expect([off.entitlement.capability, off.entitlement.status, off.currentUse.use]).toEqual(["pm", "suspended", "none"]);
    // The change log carries who and why, as ADR-043 requires of every capability, pm included.
    const [change] = h.db.all("entitlementChange") as { capability: string; toStatus: string; reason: string; actorUserId: string }[];
    expect([change.capability, change.toStatus, change.reason]).toEqual(["pm", "suspended", "An association-only company: PM was never sold to them"]);
    // And back on again, because a company that buys Property Management later must be able to have it.
    const on = await set({ capability: "pm", status: "active", reason: "They bought Property Management" });
    expect([on.entitlement.status, on.currentUse.use]).toEqual(["active", "full"]);
    expect(h.db.all("entitlement").filter((e) => (e as { capability: string }).capability === "pm")).toHaveLength(1);
  });

  it("is one transaction: if the change row cannot be written, the Entitlement is not changed either", async () => {
    await set();
    const failing = {
      $transaction: <T,>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
        h.db.runner.$transaction((tx) =>
          fn(new Proxy(tx, { get: (t, p) => (p === "entitlementChange" ? { create: async () => { throw new Error("write failed"); } } : (t as never)[p]) }) as Prisma.TransactionClient),
        ),
    };
    await expect(setEntitlement({ companyId: C, capability: "assoc", status: "suspended", reason: "x", actor: STAFF }, failing)).rejects.toThrow("write failed");
    expect(h.db.all("entitlement")[0].status).toBe("active");
    expect(h.db.all("entitlementChange")).toHaveLength(1);
  });

  it("describes each switched capability with its Current Use and log; no row is none", async () => {
    await set({ capability: "sales" });
    const out = await describeCompanyEntitlements(C);
    expect(out.map((m) => [m.capability, m.currentUse.use, m.changes.length])).toEqual([
      ["assoc", "none", 0],
      ["sales", "full", 1],
    ]);
    expect((await companyCurrentUse(undefined, "sales")).use).toBe("none"); // no Company id fails closed
  });
});

describe("user module access (layer 2): the Company admin's, within the Entitlement", () => {
  it("with no row, ADMIN users may enter and others may not", async () => {
    expect(await userMayEnter({ id: ADMIN, role: "ADMIN", companyId: C }, "assoc")).toBe(true);
    expect(await userMayEnter({ id: MANAGER, role: "MANAGER", companyId: C }, "assoc")).toBe(false);
    expect(await userMayEnter({ id: ADMIN, role: "ADMIN", companyId: null }, "assoc")).toBe(false);
  });

  it("refuses a grant while the Company is not entitled, and allows it once it is", async () => {
    await expect(setUserModuleAccess({ companyId: C, userId: MANAGER, capability: "assoc", granted: true, actor: { userId: ADMIN }, reason: "Agreed with the company" })).rejects.toMatchObject({ code: "MODULE_DISABLED", statusCode: 403 });
    expect(h.db.all("userModuleAccess")).toEqual([]);
    await set();
    await setUserModuleAccess({ companyId: C, userId: MANAGER, capability: "assoc", granted: true, actor: { userId: ADMIN }, reason: "Agreed with the company" });
    expect(await userMayEnter({ id: MANAGER, role: "MANAGER", companyId: C }, "assoc")).toBe(true);
    // A grant for one Module is not a grant for the other.
    expect(await userMayEnter({ id: MANAGER, role: "MANAGER", companyId: C }, "sales")).toBe(false);
    // Writing layer 2 never touches the Entitlement or its log.
    expect(h.db.all("entitlementChange")).toHaveLength(1);
  });

  it("a revoke is always allowed, and keeps one admin out of one Module", async () => {
    await setUserModuleAccess({ companyId: C, userId: ADMIN, capability: "sales", granted: false, actor: { userId: ADMIN }, reason: "Agreed with the company" });
    expect(await userMayEnter({ id: ADMIN, role: "ADMIN", companyId: C }, "sales")).toBe(false);
    expect(await userMayEnter({ id: ADMIN, role: "ADMIN", companyId: C }, "assoc")).toBe(true);
    const list = await listCompanyModuleAccess(C);
    expect(list.map((u) => [u.role, u.access.assoc, u.access.sales])).toEqual([
      ["ADMIN", { granted: true, explicit: false }, { granted: false, explicit: true }],
      ["MANAGER", { granted: false, explicit: false }, { granted: false, explicit: false }],
    ]);
  });

  it("refuses another Company's user, a non-staff login, pm and unknown capabilities", async () => {
    await set();
    await expect(setUserModuleAccess({ companyId: "665f0000000000000000c0ff", userId: MANAGER, capability: "assoc", granted: true, actor: { userId: ADMIN }, reason: "Agreed with the company" })).rejects.toMatchObject({ code: "USER_NOT_FOUND" });
    await expect(setUserModuleAccess({ companyId: C, userId: TENANT, capability: "assoc", granted: true, actor: { userId: ADMIN }, reason: "Agreed with the company" })).rejects.toMatchObject({ code: "USER_NOT_STAFF" });
    await expect(setUserModuleAccess({ companyId: C, userId: MANAGER, capability: "pm", granted: true, actor: { userId: ADMIN }, reason: "Agreed with the company" })).rejects.toBeInstanceOf(ModuleAccessRuleError);
    await expect(setUserModuleAccess({ companyId: C, userId: MANAGER, capability: "assoc", granted: "yes", actor: { userId: ADMIN }, reason: "Agreed with the company" })).rejects.toMatchObject({ code: "BAD_INPUT" });
    expect(EntitlementRuleError).toBeDefined();
  });

  /*
   * A GRANT SAYS WHY (the owner, PLATFORM.md section 4; measured and built 16 November 2026).
   *
   * His sentence was about the module switch - "a switch that turns off a third of someone's
   * product and records 'no reason' is not an audit" - and the switch was innocent: ADR-043 has
   * demanded a reason there since it was written. The "no reason" rows on that screen are these:
   * the per-user grant, where it was optional and the screen sent none.
   */
  it("refuses a grant or a revoke with no reason, and writes nothing", async () => {
    await set();
    const before = h.db.all("userModuleAccess");
    await expect(
      setUserModuleAccess({ companyId: C, userId: MANAGER, capability: "assoc", granted: true, actor: { userId: ADMIN } }),
    ).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    await expect(
      setUserModuleAccess({ companyId: C, userId: MANAGER, capability: "assoc", granted: false, actor: { userId: ADMIN }, reason: "   " }),
    ).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    const after = h.db.all("userModuleAccess");
    expect(after.length).toBe(before.length);
  });

  it("keeps the reason on the row it writes", async () => {
    await set();
    await setUserModuleAccess({ companyId: C, userId: MANAGER, capability: "assoc", granted: true, actor: { userId: ADMIN }, reason: "  Took over the Association books  " });
    const rows = h.db.all("userModuleAccess").filter((r) => r.userId === MANAGER && r.capability === "assoc");
    expect(rows[0]).toMatchObject({ granted: true, reason: "Took over the Association books", changedByUserId: ADMIN });
  });
});
