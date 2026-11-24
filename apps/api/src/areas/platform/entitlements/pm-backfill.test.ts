import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE PROPERTY MANAGEMENT BACKFILL (the owner, 16 November 2026, 18:45 - "buy the landmine first").
 *
 * Every paying company holds PM in fact and has no Entitlement row saying so, and a MISSING row reads
 * as "none" - not as null, because in Mongo an optional field never written is missing. So the first
 * PM route that asks the entitlement question takes Property Management away from every company and
 * every manager at once.
 *
 * What these cases pin is mostly what the backfill must REFUSE to do, because the dangerous version
 * of this script is the one that "tidies up" rows somebody set deliberately.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { backfillPmEntitlementForCompany, EntitlementRuleError, setEntitlement } from "./entitlement.service";
import { currentUse } from "./current-use";

const C = "665f0000000000000000c001";
const C2 = "665f0000000000000000c002";
const STAFF = { userId: "665f0000000000000000a0ff", role: "GLOBAL_ADMIN" };
const MADE_ON = new Date("2024-03-05T08:00:00.000Z");
const REASON = "ADR-027 backfill: held PM since it was created, with no row to say so.";

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Barwaaqo Properties", currency: "USD", createdAt: MADE_ON });
  h.db.seed("company", { id: C2, name: "Hodan Estates", currency: "USD", createdAt: new Date("2025-01-20T00:00:00.000Z") });
});

const run = (companyId = C, over: Record<string, unknown> = {}) =>
  backfillPmEntitlementForCompany({ companyId, reason: REASON, actor: STAFF, ...over } as never);

describe("the PM entitlement backfill", () => {
  it("THE LANDMINE: with no row, PM reads as gone - and the backfill is what stops that", async () => {
    // This is the fuse, stated as a test: no row, and Current Use says "none".
    expect(currentUse(null, new Date()).use).toBe("none");

    const r = await run();
    expect(r.outcome).toBe("created");

    const rows = h.db.all("entitlement");
    expect(rows).toEqual([
      expect.objectContaining({ companyId: C, capability: "pm", status: "active", source: "plan", endsOn: null }),
    ]);
    expect(currentUse(rows[0] as never, new Date()).use).toBe("full");
  });

  it("starts on the company's own createdAt, not today, because that is when it began holding PM", async () => {
    const r = await run();
    expect(r.startsOn?.toISOString()).toBe(MADE_ON.toISOString());
    expect((h.db.all("entitlement")[0] as { startsOn: Date }).startsOn.toISOString()).toBe(MADE_ON.toISOString());
  });

  it("writes the EntitlementChange with the actor and the reason, in the same transaction (ADR-043)", async () => {
    await run();
    expect(h.db.all("entitlementChange")).toEqual([
      expect.objectContaining({
        companyId: C,
        capability: "pm",
        fromStatus: null,
        toStatus: "active",
        fromSource: null,
        toSource: "plan",
        actorUserId: STAFF.userId,
        reason: REASON,
        paymentRef: null,
      }),
    ]);
  });

  it("is idempotent: a second run creates nothing and appends no change", async () => {
    await run();
    const after1 = JSON.stringify(h.db.all("entitlement"));
    const changes1 = h.db.all("entitlementChange").length;

    const second = await run();
    expect(second.outcome).toBe("already-had-one");
    expect(JSON.stringify(h.db.all("entitlement"))).toBe(after1);
    expect(h.db.all("entitlementChange").length).toBe(changes1);
  });

  // ------------------------------------------------------------------ the refusals that matter

  it("NEVER reinstates a PM row somebody ended deliberately", async () => {
    // Seed a pm row that is suspended: somebody decided this, and a backfill does not undo decisions.
    h.db.seed("entitlement", {
      id: "665f0000000000000000e001",
      companyId: C,
      capability: "pm",
      source: "manual_override",
      status: "suspended",
      startsOn: MADE_ON,
      endsOn: null,
    });

    const r = await run();
    expect(r.outcome).toBe("already-had-one");
    expect(r.existingStatus).toBe("suspended");
    // Untouched, and nothing appended.
    expect(h.db.all("entitlement")).toEqual([expect.objectContaining({ status: "suspended", source: "manual_override" })]);
    expect(h.db.all("entitlementChange")).toEqual([]);
  });

  it("refuses a reason that is empty or blank, like every other Entitlement change", async () => {
    await expect(run(C, { reason: "" })).rejects.toThrow(EntitlementRuleError);
    await expect(run(C, { reason: "   " })).rejects.toThrow(/reason is required/i);
    expect(h.db.all("entitlement")).toEqual([]);
  });

  it("refuses an actor who is not platform staff", async () => {
    await expect(run(C, { actor: { userId: "665f0000000000000000a001", role: "ADMIN" } })).rejects.toThrow(/platform staff/i);
    expect(h.db.all("entitlement")).toEqual([]);
  });

  it("refuses a company that does not exist, rather than writing a row against nothing", async () => {
    await expect(run("665f0000000000000000dead")).rejects.toThrow(/not found/i);
    expect(h.db.all("entitlement")).toEqual([]);
  });

  it("touches only the company it was given", async () => {
    await run(C);
    expect(h.db.all("entitlement").map((e) => (e as { companyId: string }).companyId)).toEqual([C]);
    await run(C2);
    expect(h.db.all("entitlement").length).toBe(2);
  });

  /*
   * THIS TEST SAID THE OPPOSITE SIX HOURS AGO, and the change is the owner's, not mine.
   *
   * At 18:45 he bought the backfill alone and ADR-027 still held: `setEntitlement` refused `pm`
   * outright, and this backfill was the one narrow exception to that refusal. At 20:30 he bought the
   * write gate - "A line I invented does not get to beat a measurement" - and a gate that cannot be
   * switched off can never fire, so the front door had to open.
   *
   * WHAT STILL MATTERS, AND IS WHAT THIS TEST NOW GUARDS: the two doors do different things, and the
   * backfill's narrowness was never about the refusal. It only ever CREATES, so it cannot quietly
   * reinstate a `pm` row that somebody suspended on purpose; `setEntitlement` is the door a person
   * walks through deliberately, with a reason and their name against it. Both facts are asserted
   * here, because losing either one loses the point.
   */
  it("the front door now writes pm - a decision, with a reason and a name - while the backfill still only creates", async () => {
    // The front door: platform staff may now switch PM off for a company that was never sold it.
    const off = await setEntitlement({ companyId: C, capability: "pm", status: "suspended", reason: "Association-only company; PM was never sold to them", actor: STAFF });
    expect([off.entitlement.capability, off.entitlement.status, off.currentUse.use]).toEqual(["pm", "suspended", "none"]);

    // And the backfill does NOT undo that decision: it finds the row, leaves it exactly alone, and
    // says so. This is the assertion that was worth keeping out of the whole test.
    const result = await run(C);
    expect(JSON.stringify(result)).toMatch(/already-had-one/);
    expect(h.db.all("entitlement").map((e) => (e as { status: string }).status)).toEqual(["suspended"]);
    expect(h.db.all("entitlementChange").length, "a backfill that changed nothing writes no change log").toBe(1);
  });
});
