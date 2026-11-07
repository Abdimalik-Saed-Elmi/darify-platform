import type { NextFunction, Request, Response } from "express";

/**
 * STUB of section F's module switch (brief 8, orchestrator note): `requireModule("assoc")`,
 * driven by ENABLED_MODULES. Section E writes against this interface; integration takes F's file.
 * This stub's reading: a comma-separated ENABLED_MODULES; unset means PM only, so an assoc or
 * sales route answers 404 until the module is switched on.
 */
export type ModuleKey = "pm" | "assoc" | "sales";

export function enabledModules(env: string | undefined = process.env.ENABLED_MODULES): Set<string> {
  const list = (env ?? "pm").split(",").map((m) => m.trim().toLowerCase()).filter(Boolean);
  return new Set(list.length ? list : ["pm"]);
}

export function requireModule(module: ModuleKey) {
  return (_req: Request, res: Response, next: NextFunction) => {
    if (enabledModules().has(module)) return next();
    return res.status(404).json({ success: false, error: "Not found" });
  };
}
