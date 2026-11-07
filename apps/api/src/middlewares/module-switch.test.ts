import { afterEach, describe, expect, it } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { isModuleEnabled, requireModule } from "./module-switch";

const saved = process.env.ENABLED_MODULES;
afterEach(() => {
  if (saved === undefined) delete process.env.ENABLED_MODULES;
  else process.env.ENABLED_MODULES = saved;
});

function hit(module: "sales" | "assoc") {
  let status = 0;
  let body: unknown;
  let passed = false;
  const res = { status: (c: number) => ((status = c), res), json: (b: unknown) => ((body = b), res) };
  requireModule(module)({ user: { companyId: "c1" } } as unknown as Request, res as unknown as Response, (() => (passed = true)) as NextFunction);
  return { status, body, passed };
}

describe("the module switch (brief 8 F)", () => {
  it("is off unless named: unset, empty and other names keep sales off", () => {
    expect(isModuleEnabled("sales", "c1", {})).toBe(false);
    expect(isModuleEnabled("sales", "c1", { ENABLED_MODULES: "" })).toBe(false);
    expect(isModuleEnabled("sales", "c1", { ENABLED_MODULES: "assoc,salesx" })).toBe(false);
    expect(isModuleEnabled("sales", "c1", { ENABLED_MODULES: " Assoc , SALES " })).toBe(true);
  });

  it("answers 403 MODULE_DISABLED when off and passes through when on", () => {
    delete process.env.ENABLED_MODULES;
    expect(hit("sales")).toMatchObject({ status: 403, passed: false, body: { code: "MODULE_DISABLED", module: "sales" } });
    process.env.ENABLED_MODULES = "sales";
    expect(hit("sales")).toMatchObject({ passed: true });
    expect(hit("assoc")).toMatchObject({ status: 403, passed: false });
  });
});
