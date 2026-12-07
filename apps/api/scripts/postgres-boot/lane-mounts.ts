/*
 * THE HARNESS'S MOUNTS, ONE LANE AT A TIME.
 *
 * serve-aggregate.ts serves the APPLICATION'S OWN routers at the APPLICATION'S OWN paths - that is
 * the whole value of the harness, and the reason a PASS from the comparator above it is a statement
 * about the application rather than about a reimplementation. What changes between workers is WHICH
 * routers, so the mounting is a lane here instead of an edit to the server.
 *
 *   m1c              - M1a/M1c's two admin routers, UNCHANGED. Adding lanes must not move M1c, and
 *                      this function is byte-for-byte the two `app.use` lines it has always had.
 *   m2-core-manager  - M2 worker `m2-core-manager`: the 27 read routes of manager/buildings,
 *                      manager/units, manager/owners, manager/units-of-measure,
 *                      property-owner/units, utility/units, utility/my-companies and
 *                      utility/occupied-units, at the paths src/index.ts, Manager.Routes.ts,
 *                      PropertyOwner.Routes.ts and utility/index.ts mount them.
 *   m2-settings      - M2 lane `m2-settings`: the 15 read routes of global/settings (9) and
 *                      utility/settings (6). integrationSettingsRoutes, emailTemplatesRoutes,
 *                      settings-integration.Routes and pdf.Routes are the APPLICATION'S OWN routers,
 *                      imported whole (none of them calls `authenticate` itself; their write
 *                      registrations are mounted too, and the comparator issues and enumerates GETs
 *                      only). settingsRoutes.ts is NOT imported whole, because it calls the real
 *                      `authenticate` (a JWT check) on its own router: its three GET handlers are
 *                      registered here, by import, at its own paths, behind its own
 *                      authorize(GLOBAL_ADMIN) - so a request to /settings/integrations/* passes
 *                      through that authorize exactly as it does in routes/global/index.ts, where
 *                      /settings is mounted first. Likewise GET /utility/settings is the
 *                      application's own getUtilitySettings at utility/index.ts's path, behind its
 *                      requireWritableCompany and checkRole([UTILITY_ADMIN]).
 *   m2-inventory     - M2 lane `m2-inventory`: the 18 read routes of admin/inventory and
 *                      manager/inventory. ONE router, the application's own Inventory.Routes.ts,
 *                      mounted twice: under admin/index.ts's router-level middleware
 *                      (requireWritableCompany, authorize(ADMIN)) and under Manager.Routes.ts's
 *                      (requireWritableCompany, checkRole([MANAGER]), requireManagerScope), in each
 *                      file's own order. `authenticate` is replaced by the header middleware exactly
 *                      as for every other lane. The router's WRITE registrations are mounted too
 *                      (it is imported whole); the comparator issues GETs only and enumerates GETs.
 *   m2-tenancy-people - M2 lane `m2-tenancy-people` (tickets 46 and 61): all 24 read routes of
 *                      admin/ and manager/ unit-assignments, tenants, tenants/:tenantId,
 *                      tenants/:tenantId/leases, tenants/:tenantId/documents, users, users/:userId,
 *                      unit-types and facilities, and admin/ persons, the application's own routers
 *                      imported whole. Five manager reads answer 500 on MongoDB itself; they are
 *                      mounted under the owner's ruling #25(a) and their difference is declared.
 *   m2-auth-audit    - M2 lane `m2-auth-audit` (ticket 52): the 11 read routes of auth/ (check,
 *                      profile, invitation/:token, reservation-link/:token - the handlers by import,
 *                      no rate limiter) and global/ and admin/ audit-logs (their routers whole).
 *   m2-accounting    - ticket 66, ported from origin/m2-accounting-hygiene-1126: the 27 read routes of
 *                      admin/accounting (17), admin/expenses (5) and manager/expenses (5).
 *   m2-core-admin, m2-financial-admin, m2-financial-manager, m2-admin-reports, m2-reports-manager,
 *   m2-hrm-branches, m2-pos - ticket 66, each ported from its own Nov-26 branch (named in its block).
 *
 * WHAT IS HARNESS IN THE m2-core-manager LANE, declared here rather than left to be discovered:
 *
 *   1. `authenticate` is replaced, exactly as in M1c: the real middleware verifies a JWT and
 *      hydrates req.user from the database. serve-aggregate.ts sets req.user from headers instead.
 *      NOTHING ELSE about the request changes - and in particular `checkRole` and
 *      `requireManagerScope` are the APPLICATION'S OWN middleware, mounted here in the application's
 *      own order, because a manager's building scope is precisely what this lane exists to compare.
 *      `requireWritableCompany` is mounted too; it is a pass-through for every non-mutating method
 *      (middlewares/company-access.ts:12-15), so on a GET-only lane it is the real one doing the
 *      real nothing.
 *   2. Two routers are BUILT HERE rather than imported: PropertyOwner.Routes.ts and
 *      utility/index.ts register their handlers directly on their top-level router, alongside ~40
 *      other routes and every write route in those portals. Importing them whole would put several
 *      hundred GET registrations into the route table, and the comparator fails a run where any read
 *      route has no request plan - so the coverage claim would be unmeetable and the WRITE routes the
 *      owner excluded from M2 by name would be mounted. These two routers therefore register THE
 *      APPLICATION'S OWN HANDLER FUNCTIONS, by import, at THE APPLICATION'S OWN PATHS, with the
 *      application's own `checkRole`. No handler, validation or service is re-implemented; what is
 *      harness is the subset, and the subset is these eight groups.
 *
 * #121 - ONE FILE PER LANE, LOADED ONLY FOR THAT LANE, AND NO MIXED LANE.
 *
 *   1. Each lane's mounts live in scripts/postgres-boot/lanes/<lane>.ts (the `if (lane === ...)` blocks
 *      this file held at c7af2230, moved verbatim). mountLane() `require`s that ONE file when the lane
 *      is served, so a lane loads exactly the routers it mounts: deleting a module router file breaks
 *      the lanes that mount it - by name, at boot - and no other lane (proved by the deletion plant in
 *      scripts/p2/lane-split/). The `require`s are string literals, so reach.mjs's import graph and
 *      the TypeScript compiler both see every edge.
 *   2. The four lanes that mounted a buildings/core module router BESIDE other groups' routers
 *      (m2-core-admin, m2-core-manager, m2-tenancy-people, m2-hrm-branches) are each split into
 *      `<lane>-module` (the module's routers only) and `<lane>-rest` (the rest). A module lane can then
 *      be served from the pinned ref - or replayed from its recording - while the rest stays on main.
 *      reach.mjs measures it: `totals.mixedModuleLanes` must be 0. The union of the two halves' route
 *      tables is the old lane's table (scripts/p2/lane-split/evidence/split-proof.json).
 */
import type { Express } from "express";

export const LANES = ["m1c", "m2-core-manager-module", "m2-core-manager-rest", "m2-settings", "m2-associations", "m2-associations-seed", "m2-inventory", "m2-leases", "m2-tenancy-people-module", "m2-tenancy-people-rest", "m2-utility-billing", "m2-owner-tenant-financials", "m2-global-platform", "m2-messaging-webhooks", "m2-maintenance-suppliers", "m2-auth-audit", "m2-accounting", "m2-core-admin-module", "m2-core-admin-rest", "m2-financial-admin", "m2-financial-manager", "m2-admin-reports", "m2-reports-manager", "m2-hrm-branches-module", "m2-hrm-branches-rest", "m2-pos"] as const;
export type Lane = (typeof LANES)[number];

/*
 * #134: `ported` - the routes this lane compares that NestJS now serves (src/routes/nest/ported-routes.ts),
 * as "METHOD /path". serve-aggregate.ts serves every ported route through that composition root and adds
 * the lane's claims to its route table (ported-claims.ts), so a read that moves stays compared.
 */
type LaneFile = { mount: (app: Express, lane: string) => void; ported?: readonly string[] };

/*
 * THE LANE -> FILE MAP. Each entry is a function, so nothing is loaded until mountLane() calls it, and
 * each `require` names its file as a literal (no computed path): the compiler and reach.mjs's graph
 * follow it, and a lane whose file is missing is a compile error here, not a silent skip.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
const LANE_FILES: Record<Lane, () => LaneFile> = {
  m1c: () => require("./lanes/m1c"),
  "m2-core-manager-module": () => require("./lanes/m2-core-manager-module"),
  "m2-core-manager-rest": () => require("./lanes/m2-core-manager-rest"),
  "m2-settings": () => require("./lanes/m2-settings"),
  "m2-associations": () => require("./lanes/m2-associations"),
  "m2-associations-seed": () => require("./lanes/m2-associations"),
  "m2-inventory": () => require("./lanes/m2-inventory"),
  "m2-leases": () => require("./lanes/m2-leases"),
  "m2-tenancy-people-module": () => require("./lanes/m2-tenancy-people-module"),
  "m2-tenancy-people-rest": () => require("./lanes/m2-tenancy-people-rest"),
  "m2-utility-billing": () => require("./lanes/m2-utility-billing"),
  "m2-owner-tenant-financials": () => require("./lanes/m2-owner-tenant-financials"),
  "m2-global-platform": () => require("./lanes/m2-global-platform"),
  "m2-messaging-webhooks": () => require("./lanes/m2-messaging-webhooks"),
  "m2-maintenance-suppliers": () => require("./lanes/m2-maintenance-suppliers"),
  "m2-auth-audit": () => require("./lanes/m2-auth-audit"),
  "m2-accounting": () => require("./lanes/m2-accounting"),
  "m2-core-admin-module": () => require("./lanes/m2-core-admin-module"),
  "m2-core-admin-rest": () => require("./lanes/m2-core-admin-rest"),
  "m2-financial-admin": () => require("./lanes/m2-financial-admin"),
  "m2-financial-manager": () => require("./lanes/m2-financial-manager"),
  "m2-admin-reports": () => require("./lanes/m2-admin-reports"),
  "m2-reports-manager": () => require("./lanes/m2-reports-manager"),
  "m2-hrm-branches-module": () => require("./lanes/m2-hrm-branches-module"),
  "m2-hrm-branches-rest": () => require("./lanes/m2-hrm-branches-rest"),
  "m2-pos": () => require("./lanes/m2-pos"),
};
/* eslint-enable @typescript-eslint/no-var-requires */

/** The lanes #121 split, old name -> its two halves (for a reader holding an old report or doc). */
export const SPLIT_LANES = {
  "m2-core-admin": ["m2-core-admin-module", "m2-core-admin-rest"],
  "m2-core-manager": ["m2-core-manager-module", "m2-core-manager-rest"],
  "m2-tenancy-people": ["m2-tenancy-people-module", "m2-tenancy-people-rest"],
  "m2-hrm-branches": ["m2-hrm-branches-module", "m2-hrm-branches-rest"],
} as const;

/** Mounts the lane's routers on `app`; returns the routes it claims NestJS serves (#134; no lane claims one yet). */
export function mountLane(app: Express, lane: string): readonly string[] {
  const load = (LANE_FILES as Record<string, (() => LaneFile) | undefined>)[lane];
  if (!load) {
    const split = (SPLIT_LANES as Record<string, readonly string[]>)[lane];
    throw new Error(
      `unknown harness lane ${JSON.stringify(lane)}` +
        (split ? ` - #121 split it into ${split.join(" and ")}` : "") +
        `; the lanes are ${LANES.join(", ")}`,
    );
  }
  let file: LaneFile;
  try {
    file = load();
  } catch (e) {
    // BY NAME: the lane, its file, and the loader's own message (which names the missing module).
    throw new Error(`harness lane ${lane} cannot load its routers (scripts/postgres-boot/lanes/): ${(e as Error).message.split("\n")[0]}`);
  }
  try {
    file.mount(app, lane);
  } catch (e) {
    // A router file that loads but no longer exports what the lane mounts (an export removed, a re-export
    // left dangling) throws HERE - by name too.
    throw new Error(`harness lane ${lane} cannot mount its routers (scripts/postgres-boot/lanes/): ${(e as Error).message.split("\n")[0]}`);
  }
  return file.ported ?? [];
}
