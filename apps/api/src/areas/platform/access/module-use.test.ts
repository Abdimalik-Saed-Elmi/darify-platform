import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 16 item 6: the one-word module use the building page's "Businesses" read is handed. It must
 * agree with the gate on the Module's own routes (module-switch.test.ts), so it is driven the same
 * way: the in-memory client stands in for prisma, and the store is read on every call.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { moduleUseFor } from "./module-use";

const C = "665f0000000000000000c001";
const ADMIN = { id: "665f0000000000000000a001", role: "ADMIN", companyId: C };
const SECOND_ADMIN = { id: "665f0000000000000000a003", role: "ADMIN", companyId: C };
const MANAGER = { id: "665f0000000000000000a002", role: "MANAGER", companyId: C };

const saved = process.env.ENABLED_MODULES;
beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  process.env.ENABLED_MODULES = "assoc,sales";
});
afterEach(() => {
  if (saved === undefined) delete process.env.ENABLED_MODULES;
  else process.env.ENABLED_MODULES = saved;
});

const entitle = (capability: string, status: string) =>
  h.db.seed("entitlement", { companyId: C, capability, status, source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
const grant = (user: { id: string }, capability: string, granted: boolean) =>
  h.db.seed("userModuleAccess", { companyId: C, userId: user.id, capability, granted, changedByUserId: ADMIN.id, reason: null });

describe("moduleUseFor: the Company's Current Use, narrowed by the user's own grant", () => {
  it("follows the Entitlement, and there are two answers: full when active, none when switched off", async () => {
    expect(await moduleUseFor(ADMIN, "sales")).toBe("none");
    entitle("sales", "active");
    entitle("assoc", "trial");
    expect(await moduleUseFor(ADMIN, "sales")).toBe("full");
    expect(await moduleUseFor(ADMIN, "assoc")).toBe("full");
    h.db = new FakePrisma({ schema: true });
    entitle("sales", "suspended");
    expect(await moduleUseFor(ADMIN, "sales")).toBe("none");
  });

  it("a row still holding the withdrawn read_only state reads as full, taking nothing away", async () => {
    // The owner withdrew "read only" as a company-facing state (PLATFORM.md section 4). A row that
    // already says it must not become "off" the moment that shipped.
    entitle("assoc", "read_only");
    expect(await moduleUseFor(ADMIN, "assoc")).toBe("full");
  });

  it("a Module the Company has, but this user was not let into, is none for that user only", async () => {
    entitle("sales", "active");
    grant(ADMIN, "sales", false);
    expect(await moduleUseFor(ADMIN, "sales")).toBe("none");
    expect(await moduleUseFor(SECOND_ADMIN, "sales")).toBe("full");
    // A manager has no grant by default, and is refused by role even when granted (the catalogue's roles).
    expect(await moduleUseFor(MANAGER, "sales")).toBe("none");
    grant(MANAGER, "sales", true);
    expect(await moduleUseFor(MANAGER, "sales")).toBe("none");
  });

  it("fails closed: no user, no Company, or a Module the deployment has not released", async () => {
    entitle("sales", "active");
    expect(await moduleUseFor(undefined, "sales")).toBe("none");
    expect(await moduleUseFor({ id: ADMIN.id, role: "ADMIN", companyId: null }, "sales")).toBe("none");
    expect(await moduleUseFor(ADMIN, "sales", { env: {} })).toBe("none");
    expect(await moduleUseFor(ADMIN, "sales", { env: { ENABLED_MODULES: "assoc" } })).toBe("none");
  });
});
