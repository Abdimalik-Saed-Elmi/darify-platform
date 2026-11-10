/**
 * Layers 1 to 3 of the four (Plan p.27), asked in order, each able only to narrow the one above.
 * Platform: reads only platform records (Entitlement, UserModuleAccess) and imports no Module.
 * Layer 4 (record scope) is each Module's own service check (contract §4); it uses
 * `RecordNotInScope` from ./access-refusal.
 *
 * Layer 0, before the store: `ENABLED_MODULES`, the operator's deployment-wide release setting from
 * brief 8 (src/middlewares/module-switch.ts `isModuleEnabled`). It is not an Entitlement: it says
 * whether this deployment has released the Module to anyone at all (unset = no Module released, as
 * today), so no Entitlement row can switch on a Module the operator has not released (SW-RD-2). It
 * answers with layer 1's code, because the user's action is the same (it needs the Module).
 *
 * `checkModuleAccess` is the async sibling of the synchronous `isModuleEnabled`: it reads the store
 * on every call, with no cache.
 */
import { MODULE_CATALOGUE, type CapabilityRole, type SwitchedCapability } from "../entitlements/catalogue";
import { useAllows, type AccessMode, type CurrentUse } from "../entitlements/current-use";
import { companyCurrentUse } from "../entitlements/entitlement.service";
import { userMayEnter } from "../entitlements/user-module-access.service";
import { ACCESS_REFUSAL, AccessRefused, type AccessRefusalCode } from "./access-refusal";

/** A refusal worded with the Module's catalogue name ("This needs the Real Estate module"). */
function refuse(code: AccessRefusalCode, module: SwitchedCapability): AccessRefused {
  return new AccessRefused(code, module, ACCESS_REFUSAL[code].message(MODULE_CATALOGUE[module].name));
}

export interface AccessActor {
  id?: string;
  role?: string;
  companyId?: string | null;
}

/** The deployment-wide release setting (layer 0). Synchronous, from the environment. */
export function isReleased(module: SwitchedCapability, env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.ENABLED_MODULES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .includes(module);
}

export type ModuleAccessResult = { ok: true; currentUse: CurrentUse } | { ok: false; refusal: AccessRefused; currentUse: CurrentUse | null };

/**
 * Ask layers 0 to 3 for one request. Never throws on a refusal: returns it, so the caller (the
 * route gate, a service, a job) decides how to answer. A missing Company id fails closed at layer 1.
 */
export async function checkModuleAccess(
  module: SwitchedCapability,
  actor: AccessActor | null | undefined,
  mode: AccessMode,
  options: { env?: NodeJS.ProcessEnv; at?: Date; layers?: { user?: boolean; role?: boolean } } = {},
): Promise<ModuleAccessResult> {
  const entry = MODULE_CATALOGUE[module];
  // Layer 0: released on this deployment?
  if (!isReleased(module, options.env)) return { ok: false, refusal: refuse("MODULE_DISABLED", module), currentUse: null };
  // Layer 1: the Company's Entitlement, as Current Use.
  const use = await companyCurrentUse(actor?.companyId, module, options.at ?? new Date());
  if (use.use === "none") return { ok: false, refusal: refuse("MODULE_DISABLED", module), currentUse: use };
  if (!useAllows(use.use, mode)) return { ok: false, refusal: refuse("MODULE_READ_ONLY", module), currentUse: use };
  // Layer 2: may this user enter the Module?
  if (options.layers?.user !== false) {
    const mayEnter = !!actor?.id && (await userMayEnter({ id: actor.id, role: actor.role ?? "", companyId: actor.companyId }, module));
    if (!mayEnter) return { ok: false, refusal: refuse("MODULE_ACCESS_NOT_GRANTED", module), currentUse: use };
  }
  // Layer 3: may this role do this inside it?
  if (options.layers?.role !== false) {
    const roles = entry.roles[mode] as readonly string[];
    if (!actor?.role || !roles.includes(actor.role as CapabilityRole)) return { ok: false, refusal: refuse("INSUFFICIENT_PERMISSIONS", module), currentUse: use };
  }
  return { ok: true, currentUse: use };
}

/**
 * Layers 0 and 1 only, for work that has no user: a job, or a service called by another service.
 * The Plan's "service layer inside each module ... still holds when a background job calls in".
 */
export async function companyMayUse(module: SwitchedCapability, companyId: string | null | undefined, mode: AccessMode, options: { env?: NodeJS.ProcessEnv; at?: Date } = {}): Promise<boolean> {
  if (!isReleased(module, options.env)) return false;
  const use = await companyCurrentUse(companyId, module, options.at ?? new Date());
  return useAllows(use.use, mode);
}

/** Throwing form of `companyMayUse`, for a Module's service. */
export async function assertCompanyMayUse(module: SwitchedCapability, companyId: string | null | undefined, mode: AccessMode, options: { env?: NodeJS.ProcessEnv; at?: Date } = {}): Promise<void> {
  if (!isReleased(module, options.env)) throw refuse("MODULE_DISABLED", module);
  const use = await companyCurrentUse(companyId, module, options.at ?? new Date());
  if (use.use === "none") throw refuse("MODULE_DISABLED", module);
  if (!useAllows(use.use, mode)) throw refuse("MODULE_READ_ONLY", module);
}
