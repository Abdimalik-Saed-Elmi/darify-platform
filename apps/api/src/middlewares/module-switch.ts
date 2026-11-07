import type { NextFunction, Request, Response } from "express";

/**
 * The per-Module switch for the two new Modules (brief 8 F). Platform machinery (ADR-019).
 *
 * WHY THIS FILE EXISTS. The brief says per-company module switches and entitlements are built. They
 * are not: the Entitlement store is reserved in platform for Phase 0 step 12 (ADR-041(b),
 * area-register.ts RESERVED_PLACEMENTS), and no route checks one today. So this is the smallest
 * switch that keeps a Module off until someone turns it on: an operator setting,
 * `ENABLED_MODULES` (comma-separated, e.g. `sales,assoc`). Unset means every new Module is OFF.
 * Step 12 replaces `isModuleEnabled` with the Company's Entitlement; `requireModule` and its answer
 * stay as they are, so no route changes then.
 *
 * pm is not switched here: it is on for every Company (ADR-027), and Phase 0 does not change that.
 */

export type SwitchedModule = "sales" | "assoc";

export function isModuleEnabled(module: SwitchedModule, _companyId: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.ENABLED_MODULES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .includes(module);
}

/** 403 MODULE_DISABLED unless the Module is switched on. Mount after `authenticate`. */
export const requireModule =
  (module: SwitchedModule) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const companyId = (req as Request & { user?: { companyId?: string } }).user?.companyId;
    if (!isModuleEnabled(module, companyId)) {
      res.status(403).json({ success: false, error: "This module is not enabled for your company.", code: "MODULE_DISABLED", module });
      return;
    }
    next();
  };
