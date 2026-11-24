import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

/**
 * The per-Company switch (brief 9 SW): layers 0 to 3 at the gate, each with its own refusal code,
 * read from the Entitlement store on every request. The in-memory client stands in for prisma.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { isModuleEnabled, isModuleUsable, requireModule, requireModulesFrom } from "./module-switch";

const C = "665f0000000000000000c001";
const ADMIN = { id: "665f0000000000000000a001", role: "ADMIN", companyId: C };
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

const entitle = (capability: string, status: string, extra: object = {}) =>
  h.db.seed("entitlement", { companyId: C, capability, status, source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null, ...extra });

async function hit(gate: ReturnType<typeof requireModule>, user: object | undefined, method = "GET", body: object = {}) {
  let status = 0;
  let out: Record<string, unknown> = {};
  let passed = false;
  const res = { status: (c: number) => ((status = c), res), json: (b: Record<string, unknown>) => ((out = b), res) };
  await gate({ user, method, body } as unknown as Request, res as unknown as Response, (() => (passed = true)) as NextFunction);
  return { status, body: out, passed };
}

describe("the synchronous switch is unchanged (layer 0: released on this deployment)", () => {
  it("is off unless named: unset, empty and other names keep sales off", () => {
    expect(isModuleEnabled("sales", "c1", {})).toBe(false);
    expect(isModuleEnabled("sales", "c1", { ENABLED_MODULES: "" })).toBe(false);
    expect(isModuleEnabled("sales", "c1", { ENABLED_MODULES: "assoc,salesx" })).toBe(false);
    expect(isModuleEnabled("sales", "c1", { ENABLED_MODULES: " Assoc , SALES " })).toBe(true);
  });
});

describe("requireModule: the four layers' refusals, in order", () => {
  it("layer 0: a Module the deployment has not released is MODULE_DISABLED, whatever the Entitlement", async () => {
    entitle("assoc", "active");
    process.env.ENABLED_MODULES = "sales";
    expect(await hit(requireModule("assoc"), ADMIN)).toMatchObject({ status: 403, passed: false, body: { code: "MODULE_DISABLED", layer: 1, module: "assoc" } });
  });

  it("layer 1: no Entitlement, suspended or archived (Current Use none) is MODULE_DISABLED, for reads and writes", async () => {
    for (const m of ["GET", "POST"]) expect(await hit(requireModule("assoc"), ADMIN, m)).toMatchObject({ status: 403, body: { code: "MODULE_DISABLED", layer: 1, error: "This needs the Association Management module." } });
    for (const status of ["suspended", "archived"]) {
      h.db = new FakePrisma({ schema: true });
      entitle("assoc", status);
      expect(await hit(requireModule("assoc"), ADMIN, "GET")).toMatchObject({ status: 403, body: { code: "MODULE_DISABLED" } });
    }
  });

  it("layer 1: OFF refuses every method, reads included - off means gone, not read-only", async () => {
    // Until 16 November 2026 this case asserted the opposite half-state: that a read_only company
    // could read and not write. The owner withdrew it: "two states only, as far as a company is
    // concerned: On and Off. Off means invisible."
    entitle("assoc", "suspended");
    for (const m of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]) {
      expect(await hit(requireModule("assoc"), ADMIN, m)).toMatchObject({ status: 403, passed: false, body: { code: "MODULE_DISABLED", layer: 1 } });
    }
  });

  it("layer 1: a row still holding the withdrawn read_only state refuses nothing", async () => {
    entitle("assoc", "read_only");
    for (const m of ["GET", "POST", "DELETE"]) expect(await hit(requireModule("assoc"), ADMIN, m)).toMatchObject({ passed: true });
  });

  it("layer 1 is per Company: another Company's Entitlement does not open this one", async () => {
    entitle("assoc", "active", { companyId: "665f0000000000000000c002" });
    expect(await hit(requireModule("assoc"), ADMIN)).toMatchObject({ status: 403, body: { code: "MODULE_DISABLED" } });
    // No Company id at all (a global admin) fails closed.
    entitle("assoc", "active");
    expect(await hit(requireModule("assoc"), { id: "x", role: "GLOBAL_ADMIN" })).toMatchObject({ status: 403, body: { code: "MODULE_DISABLED" } });
  });

  it("layer 2: a user the administrator has not let in is MODULE_ACCESS_NOT_GRANTED", async () => {
    entitle("assoc", "active");
    h.db.seed("userModuleAccess", { companyId: C, userId: ADMIN.id, capability: "assoc", granted: false, changedByUserId: ADMIN.id, reason: null });
    expect(await hit(requireModule("assoc"), ADMIN)).toMatchObject({ status: 403, body: { code: "MODULE_ACCESS_NOT_GRANTED", layer: 2, error: "Ask your administrator for access to the Association Management module." } });
    // A manager with no row is not let in either.
    expect(await hit(requireModule("assoc"), MANAGER)).toMatchObject({ status: 403, body: { code: "MODULE_ACCESS_NOT_GRANTED" } });
  });

  it("layer 3: a user let in whose role may not act in the Module is INSUFFICIENT_PERMISSIONS", async () => {
    entitle("assoc", "active");
    h.db.seed("userModuleAccess", { companyId: C, userId: MANAGER.id, capability: "assoc", granted: true, changedByUserId: ADMIN.id, reason: null });
    expect(await hit(requireModule("assoc"), MANAGER)).toMatchObject({ status: 403, body: { code: "INSUFFICIENT_PERMISSIONS", layer: 3 } });
  });

  it("passes when every layer allows, and reads the store on every request (no cache)", async () => {
    const row = entitle("assoc", "active");
    expect(await hit(requireModule("assoc"), ADMIN, "POST")).toMatchObject({ passed: true });
    row.status = "suspended";
    expect(await hit(requireModule("assoc"), ADMIN, "GET")).toMatchObject({ status: 403, body: { code: "MODULE_DISABLED" } });
    row.status = "archived";
    expect(await hit(requireModule("assoc"), ADMIN, "POST")).toMatchObject({ body: { code: "MODULE_DISABLED" } });
  });

  it("requireModulesFrom requires every Module it is given, the first refusal answering", async () => {
    entitle("sales", "active");
    const gate = requireModulesFrom((req) => ((req.body as { to?: string }).to === "assoc" ? ["sales", "assoc"] : ["sales"]));
    expect(await hit(gate, ADMIN, "POST", { to: "pm" })).toMatchObject({ passed: true });
    expect(await hit(gate, ADMIN, "POST", { to: "assoc" })).toMatchObject({ status: 403, body: { code: "MODULE_DISABLED", module: "assoc" } });
    expect(gate.moduleGate).toBe("from-request");
    expect(requireModule("sales").moduleGate).toEqual(["sales"]);
  });

  it("isModuleUsable, the async sibling, answers layers 0 and 1 for services and jobs", async () => {
    expect(await isModuleUsable("assoc", C)).toBe(false);
    entitle("assoc", "active");
    // Two states: the mode does not change the answer any more.
    expect(await isModuleUsable("assoc", C, "read")).toBe(true);
    expect(await isModuleUsable("assoc", C, "write")).toBe(true);
    process.env.ENABLED_MODULES = "";
    expect(await isModuleUsable("assoc", C, "read")).toBe(false);
  });
});
