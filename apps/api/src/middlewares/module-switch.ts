import type { NextFunction, Request, Response } from "express";
import { accessRefusalBody } from "@/areas/platform/access/access-refusal";
import { checkModuleAccess, companyMayUse, isReleased } from "@/areas/platform/access/module-access";
import type { AccessMode } from "@/areas/platform/entitlements/current-use";

/**
 * The per-Company Module switch (brief 9 E, section SW). Platform machinery (ADR-019).
 *
 * Brief 8 F built a GLOBAL switch here: the operator setting `ENABLED_MODULES`. Brief 9 makes it per
 * Company: `requireModule` now asks the first three of the four layers on EVERY request
 * (src/areas/platform/access/module-access.ts), reading the Entitlement store with no cache:
 *   layer 0  the operator's `ENABLED_MODULES` (kept: whether this deployment releases the Module at all);
 *   layer 1  the Company's Entitlement, as Current Use (none -> MODULE_DISABLED; there is no third
 *            state since 16 November 2026 - off means gone, and "read only" is withdrawn);
 *   layer 2  the user's module access, set by the Company's administrator (MODULE_ACCESS_NOT_GRANTED);
 *   layer 3  the role (INSUFFICIENT_PERMISSIONS).
 * Layer 4, record scope, is each Module's own service check (RECORD_NOT_IN_SCOPE).
 *
 * `requireModule(module)` keeps its call shape, so no route changed. A request is a READ when its
 * method is GET, HEAD or OPTIONS, and a WRITE otherwise. The distinction no longer changes the
 * answer (two states), and is kept because the audit of a refusal still says which it was.
 *
 * pm is not switched here: it is on for every Company (ADR-027), and Phase 0 does not change that.
 */

export type SwitchedModule = "sales" | "assoc";

/**
 * SYNCHRONOUS, and unchanged from brief 8: is the Module released on this deployment
 * (`ENABLED_MODULES`)? It cannot read the store (a database read is async), so it answers layer 0
 * only. Kept for its one caller, `src/areas/assoc/levy-arrears.service.ts:126` (AS's file), which
 * should move to `isModuleUsable` below; its call site already awaits, so the move is one line.
 */
export function isModuleEnabled(module: SwitchedModule, _companyId: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  return isReleased(module, env);
}

/**
 * The ASYNC sibling: may this Company use the Module right now, for this mode? Layers 0 and 1, read
 * from the store on every call. For services and jobs, which have no user (layers 2 and 3 are the
 * route's).
 */
export function isModuleUsable(module: SwitchedModule, companyId: string | null | undefined, mode: AccessMode = "read"): Promise<boolean> {
  return companyMayUse(module, companyId, mode);
}

type RequestUser = { id?: string; role?: string; companyId?: string };

export function modeOfRequest(req: Request): AccessMode {
  return req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" ? "read" : "write";
}

async function gate(modules: readonly SwitchedModule[], req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as Request & { user?: RequestUser }).user;
    const mode = modeOfRequest(req);
    for (const module of modules) {
      const result = await checkModuleAccess(module, user, mode);
      if (!result.ok) {
        res.status(result.refusal.statusCode).json(accessRefusalBody(result.refusal));
        return;
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

/** Refuse unless the caller passes layers 0 to 3 for the Module. Mount after `authenticate`. */
export const requireModule = (module: SwitchedModule) =>
  tagGate((req: Request, res: Response, next: NextFunction): Promise<void> => gate([module], req, res, next), [module]);

/**
 * For a route whose Modules depend on the request (the unit handover: its target is in the body).
 * `pick` returns the Modules to require, in order.
 */
export const requireModulesFrom = (pick: (req: Request) => readonly SwitchedModule[]) =>
  tagGate((req: Request, res: Response, next: NextFunction): Promise<void> => gate(pick(req), req, res, next), "from-request");

/**
 * Every gate carries `moduleGate` (the Modules it requires, or "from-request"), so a test can walk
 * the real router and prove which routes are gated and which are not (module-switch-proof.test.ts).
 */
export type ModuleGate = ((req: Request, res: Response, next: NextFunction) => Promise<void>) & { moduleGate: readonly SwitchedModule[] | "from-request" };
function tagGate(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>, modules: readonly SwitchedModule[] | "from-request"): ModuleGate {
  return Object.assign(fn, { moduleGate: modules });
}
