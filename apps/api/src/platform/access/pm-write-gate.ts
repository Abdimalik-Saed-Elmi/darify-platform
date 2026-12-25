/**
 * THE PROPERTY MANAGEMENT WRITE GATE — layer 1, and nothing else.
 *
 * The owner, 16 November 2026, 20:30, ruling 2, after refusing 48h15 and 36h and then moving his own
 * 16-hour line:
 *
 *   "Buy it. My 16 hours was a number I made up before anyone had counted; yours is counted, pinned
 *    by a test, and it corrected your own earlier grep by 37%. A line I invented does not get to beat
 *    a measurement."
 *
 * And at 18:45, what the cut is:
 *
 *   "the backfill, plus gating only PM's routes that WRITE - create, update, post money. The read
 *    routes are invisible to an association-only company anyway; the navigation, dashboard and
 *    reports already drop them under 'off means gone'."
 *
 * WHY THIS IS NOT `requireModule`. That gate asks four layers. For `pm`, three of them are unset
 * everywhere in the system today:
 *
 *   layer 0  the deployment's `ENABLED_MODULES` - no deployment names `pm`;
 *   layer 2  the Company administrator's per-user module access - no user holds a `pm` grant;
 *   layer 3  the role - already asked by the routes themselves, and asking twice can only narrow.
 *
 * Putting pm behind layers 0 and 2 would refuse every Property Management write for every company and
 * every manager on the first request after the deploy. That is the same landmine as the missing
 * Entitlement row, which is what the backfill was bought to defuse four hours earlier - and shipping
 * the fix and the landmine together on the same night would be a poor joke.
 *
 * Layer 1 is the only layer that answers the question being bought: HAS THIS COMPANY BEEN SOLD
 * PROPERTY MANAGEMENT? A company that has is untouched. A company whose `pm` Entitlement someone
 * suspended, with a reason and their name against it, can no longer write Property Management data -
 * which is what "until PM can be switched off, we do not sell an association-only company" requires.
 *
 * READS PASS. Not as a concession, but because "off means gone" already removes PM from the
 * navigation, the dashboard, the search and the reports of a company that does not hold it, and a GET
 * that nothing links to is not a door. Gating reads as well would be a second, slower change to 82
 * more routes, and he did not buy it.
 *
 * THE DECISION IS A PURE FUNCTION, because of his standing rule of the same evening: "a gate is not
 * finished until a planted failure makes it fail". A judgement buried inside an express middleware
 * cannot be reached by a test; this one can, and `pm-write-gate.test.ts` breaks each branch of it in
 * turn and asserts the gate says no.
 */
import type { NextFunction, Request, Response } from "express";
import { accessRefusalBody } from "./access-refusal";
import { ACCESS_REFUSAL, AccessRefused } from "./access-refusal";
import { MODULE_CATALOGUE } from "../entitlements/catalogue";
import { companyCurrentUse } from "../entitlements/entitlement.service";
import type { CurrentUse } from "../entitlements/current-use";

/** A request is a read when it cannot change anything. Everything else is a write. */
export const READ_METHODS = ["GET", "HEAD", "OPTIONS"] as const;

export function isReadMethod(method: string): boolean {
  return (READ_METHODS as readonly string[]).includes(method.toUpperCase());
}

export type PmWriteDecision = { allow: true; why: "READ" | "HAS_PM" } | { allow: false; why: "NO_PM"; code: "MODULE_DISABLED" };

/**
 * Pure. Given the request's method and the Company's Current Use of pm, may it proceed?
 *
 * There is no third state (the owner, PLATFORM.md section 4: "two states only, as far as a company is
 * concerned: On and Off"), so this asks one question of the use and one of the method, and a missing
 * Entitlement row reads as `none` through `currentUse` - which is exactly why the backfill had to be
 * built before this gate could be mounted anywhere.
 */
export function pmWriteDecision(method: string, use: CurrentUse): PmWriteDecision {
  if (isReadMethod(method)) return { allow: true, why: "READ" };
  if (use.use === "full") return { allow: true, why: "HAS_PM" };
  return { allow: false, why: "NO_PM", code: "MODULE_DISABLED" };
}

function refusal(): AccessRefused {
  return new AccessRefused("MODULE_DISABLED", "pm", ACCESS_REFUSAL.MODULE_DISABLED.message(MODULE_CATALOGUE.pm.name));
}

type RequestUser = { id?: string; role?: string; companyId?: string };

/**
 * Mount on a Property Management router, after `authenticate`. Reads pass without a store read at
 * all; a write asks layer 1 with no cache, so a suspension takes effect on the Company's next write.
 *
 * Carries `moduleGate: ["pm"]` like the four-layer gates, so `pm-write-gate-proof.test.ts` can walk
 * the real router and prove which routes are gated - and, as importantly, which are NOT: `/branches`
 * is company structure, not Property Management (his ruling 1 of 20:30), and an accidentally gated
 * core route is an association-only company losing a screen it paid for.
 */
export type PmWriteGate = ((req: Request, res: Response, next: NextFunction) => Promise<void>) & {
  readonly moduleGate: readonly ["pm"];
  /** The mount this instance guards. See below for why it is not a boolean. */
  readonly pmWriteGate: string;
};

/**
 * IT IS A FACTORY, AND THE MOUNT IS NOT DECORATION. The first version of this was one shared
 * middleware tagged `pmWriteGate: true`, and the router-walk test immediately called it a disaster:
 * it reported `/owners`, `/ownerships`, `/units/:unitId/history` and nine more core routes as GATED
 * when they are not. The cause is that several of these routers are the SAME express instance mounted
 * at more than one path (`unitFeeSettingsRoutes` hangs under `/units/:unitId/fee-settings` and under
 * `/owners/:ownerId/units/:unitId/service-charge`), so a walk by object identity attributes one
 * mount's middleware to every route of every mount that shares the instance.
 *
 * Express itself is not confused - a request to `/owners/...` never runs the `/units/...` chain - but
 * a TEST that cannot tell the difference is worse than no test, because it would have reported
 * fourteen phantom violations tonight and, on another night, missed a real one in the noise.
 *
 * So each mount gets its own instance carrying its own path, and the walk asks whether the route it
 * is looking at is actually under the mount whose gate it found. That is the difference between
 * proving the gate is mounted and proving it applies.
 */
export const requirePmForWrites = (mount: string): PmWriteGate =>
  Object.assign(
    async function pmWriteGate(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (isReadMethod(req.method)) return next();
        const user = (req as Request & { user?: RequestUser }).user;
        const use = await companyCurrentUse(user?.companyId, "pm");
        const decision = pmWriteDecision(req.method, use);
        if (decision.allow) return next();
        const refused = refusal();
        res.status(refused.statusCode).json(accessRefusalBody(refused));
      } catch (err) {
        next(err);
      }
    },
    { moduleGate: ["pm"] as const, pmWriteGate: mount },
  );

/* ============================================================================================
 * WHICH MOUNTS, AS DATA, SO A TEST CAN JUDGE THE REAL ROUTER AGAINST IT
 *
 * The classification is not a prefix list somebody typed. It is read off
 * `src/architecture/area-register.ts`, the architecture's own ADR-backed record of which area owns
 * which model, and it corrected the hand-written list the 22 hours were costed against in eight
 * places. That list called EIGHT mounts Property Management's that the register does not:
 *
 *   /buildings /units /unit-types /facilities /ownerships   Building, Unit, UnitType, Facility and
 *                                                           Ownership are all CORE models;
 *   /owners                                                 writes User, which is platform's;
 *   /utility-companies /bulk-utility-bills                  the utility area, not pm.
 *
 * The owner's own ruling 1 of 16 November 2026, 20:30 is the reasoning, applied to more than the mount
 * he was asked about: "a branch groups buildings, and buildings belong to all three businesses... if a
 * module cannot be used without it, it is not that module's." An association-only company has
 * buildings, units, unit types, facilities and ownerships. Gating their writes on pm would have taken
 * five screens from a company that paid for them. /branches is ungated by the same ruling, in words:
 * "Leave all 16 writes ungated."
 *
 * /FINANCIAL IS CUT IN TWO, on the line he gave at 23:25 the same day: "Anything the books need to exist
 * is core. Anything that bills a tenant is Property Management. A bank deposit, a payment method, an
 * account - core; an invoice or a tenant payment - PM." Of its 35 writes 9 are core and ungated
 * (/accounts 4, /payment-methods 3, /bank-deposits 2) and 26 are Property Management's and gated
 * (/invoices 9, /payments 6, /utility-charges 4, /owner-invoices 5, /owner-invoice-payments 2).
 *
 * TWO JUDGEMENTS HIS THREE EXAMPLES DID NOT SETTLE, recorded here rather than left implicit:
 *
 *   OWNER INVOICES bill an OWNER, not a tenant, so his sentence does not reach them by its letter.
 *   They are Property Management's by its spirit and by the architecture: `OwnerInvoice`,
 *   `OwnerInvoiceLine` and `OwnerInvoicePayment` are all pm models in the area register, and an
 *   owner invoice is how a managing agent charges for managing - which is the business, not the
 *   books. An association-only company has no owner invoices to raise.
 *
 *   THE WAAFIPAY ROUTES (`/invoices/:id/pay-waafi`, the waafi cancel, the payment refund) are not a
 *   separate group: each hangs off an invoice or a payment and is gated with it. Paying an invoice is
 *   the invoice's business. `GET /waafipay/availability` is a read and is untouched.
 *
 * WHERE THE GATE IS PUT ON (ADR-060): the binders of the routes, src/routes/nest/binders/; each names its
 * mount here. The gates of /financial are on BOTH mounts, the admin's and the manager's, as one router of
 * theirs was mounted on both; every other gate is on the admin mount only.
 * ============================================================================================ */

/** Property Management's mounts: every write below them needs the Company to hold pm. */
export const PM_GATED_MOUNTS = [
  "/units/:unitId/leases",
  "/units/:unitId/reservations",
  "/units/:unitId/fee-settings",
  "/units/:unitId/assignment",
  "/unit-assignments",
  "/tenants/:tenantId/leases",
  "/leases/:leaseId/lease-tenants",
  "/leases/:leaseId/schedules",
  "/lease-tenants",
  "/rent-schedules",
  "/leases",
  "/reservations",
  "/tenants",
  // A Document is a CORE model, but a document attached to a Lease or a Tenant is reachable only
  // through Property Management - an association-only company has neither - so the attachment is
  // PM's act even though the row it writes is core's. The router walk found these two: they sit under
  // /leases and /tenants and had no gate.
  "/tenants/:tenantId/documents",
  "/leases/:leaseId/documents",
  "/maintenance-requests",
  "/buildings/:buildingId/maintenance-requests",
  "/branches/:branchId/maintenance-requests",
  "/expenses",
  "/pm/buildings/:buildingId",
  // --- /financial, route by route (his ruling of 23:25). "Anything that bills a tenant is Property
  // Management." 26 of that router's 35 writes. The three core groups are in NEVER_GATED_MOUNTS
  // below, and longest-match means these win over nothing - /financial itself is on neither list,
  // deliberately, because the router is split and a blanket answer for it would be wrong either way.
  "/financial/invoices",
  "/financial/payments",
  "/financial/utility-charges",
  "/financial/owner-invoices",
  "/financial/owner-invoice-payments",
] as const;

/**
 * Mounts that must NEVER carry this gate, because an association-only company needs them. The first
 * is the owner's ruling 1 of 16 November 2026, 20:30, in his words - "Leave all 16 writes ungated" -
 * and the rest are the five the area register calls core and the two it calls platform's and
 * utility's. A gated core route is an association-only company losing a screen it paid for, which is
 * the harm the route-by-route review exists to prevent, so it is asserted and not merely intended.
 */
export const NEVER_GATED_MOUNTS = [
  "/branches",
  "/buildings",
  "/units",
  "/unit-types",
  "/facilities",
  "/ownerships",
  "/owners",
  "/utility-companies",
  "/bulk-utility-bills",
  // --- /financial's core groups (his ruling of 23:25). "Anything the books need to exist is core...
  // A bank deposit, a payment method, an account - core." Nine writes. Gating any of these would stop
  // an association-only company banking its own cash, which is why /financial was left out at 20:30.
  "/financial/accounts",
  "/financial/payment-methods",
  "/financial/bank-deposits",
  "/accounting",
  "/associations",
  "/assoc",
  "/sales",
  "/module-access",
  "/persons",
  "/dashboard",
  "/reports",
] as const;

export type ListedForGating = { method: string; path: string; gated: boolean };

export type GatingJudgement = {
  ok: boolean;
  /** Under a PM mount, a write, and NOT gated. The hole this gate exists to close. */
  missing: string[];
  /** Gated although it belongs to a mount that must never be gated. The harm he warned about. */
  overreach: string[];
};

export const under = (path: string, mount: string): boolean => path === mount || path.startsWith(`${mount}/`);

/**
 * THE LONGEST MOUNT WINS, and this is not a detail. `/units` must never be gated (Unit is a core
 * model) while `/units/:unitId/leases` must be (Lease is Property Management's). A first-match rule
 * made the core mount swallow its own PM children and reported thirteen of them as violations. The
 * specific statement about a path beats the general one above it - which is also how express itself
 * reads a route table.
 */
function classify(path: string): { kind: "pm" | "never" | "neither"; mount: string } {
  let best: { kind: "pm" | "never"; mount: string } | null = null;
  for (const m of PM_GATED_MOUNTS) if (under(path, m) && (!best || m.length > best.mount.length)) best = { kind: "pm", mount: m };
  for (const m of NEVER_GATED_MOUNTS) if (under(path, m) && (!best || m.length > best.mount.length)) best = { kind: "never", mount: m };
  return best ?? { kind: "neither", mount: "" };
}

/**
 * Pure. Judge the real router against the two lists above.
 *
 * It is a function and not an inline loop inside a test for the owner's standing reason of the same
 * evening: "a gate is not finished until a planted failure makes it fail." A planted route can be
 * handed to this, and `pm-write-gate.test.ts` does exactly that - an ungated PM write makes `missing`
 * non-empty, a gated `/branches` write makes `overreach` non-empty, and either makes `ok` false.
 */
export function judgePmGating(routes: readonly ListedForGating[]): GatingJudgement {
  const missing: string[] = [];
  const overreach: string[] = [];
  for (const r of routes) {
    const label = `${r.method.toUpperCase()} ${r.path}`;
    const { kind, mount } = classify(r.path);
    if (kind === "never") {
      if (r.gated) overreach.push(`${label} (under ${mount}, which must never be gated)`);
      continue;
    }
    if (kind !== "pm") continue;
    if (!isReadMethod(r.method) && !r.gated) missing.push(`${label} (under ${mount}, a write with no pm gate)`);
  }
  return { ok: missing.length === 0 && overreach.length === 0, missing, overreach };
}
