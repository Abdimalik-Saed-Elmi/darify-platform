/*
 * P2-01 (issue #99) - WHICH WRITE REGISTRATIONS ARE THE buildings/core MODULE'S, TAKEN FROM THE
 * REAL ROUTER, NOT FROM A PATH GUESS.
 *
 * The app below mounts THE APPLICATION'S OWN admin and manager routers at the prefixes
 * src/index.ts mounts them at (`/api/v1/admin`, `/api/v1/manager`), so the outer guard chain and
 * every `adminRoutes.use(...)` / `router.use(...)` mount is the real one. It is walked with the A/B
 * comparator's own walker (scripts/ab-comparator/route-table.ts `walkRouteLayers`, the walk
 * `enumerateRouteTable` is made of) - NOT its GET filter, because what is wanted here is the writes.
 *
 * SELECTION IS BY ROUTER OBJECT. A registration is the module's when the Router it is registered
 * on is one of the module's routers (MODULE_ROUTERS, the routers the plan's section 1.1 names). A
 * path prefix would not do: `/buildings/:buildingId/maintenance-requests` and
 * `/units/:unitId/leases` sit under the module's mounts and are pm's. So a second net is kept: every
 * write under one of the module's mount prefixes that is NOT on a module router is listed as a
 * NEIGHBOUR in the pinned inventory, so a write added beside the module (a new router mounted under
 * /buildings, say) changes the inventory too and cannot slip past either list.
 *
 * Two module-router registrations are carved out BY NAME, each with the plan's reason; a carve-out
 * that no longer matches a registration is itself a failure (a stale exclusion hides nothing, but
 * it says something false).
 */
import express from "express";
import adminRoutes from "@/routes/admin";
import managerRoutes from "@/routes/manager/Manager.Routes";
import {
  branchCoreRoutes,
  buildingCoreRoutes,
  managerBuildingCoreRoutes,
} from "@/routes/admin/building/Building.Routes";
import buildingBusinessesRoutes from "@/routes/admin/building/BuildingBusinesses.Routes";
import ownershipUnderUnitRoutes from "@/routes/admin/unit/OwnershipUnderUnit.Routes";
import ownershipByIdRoutes from "@/routes/admin/unit/OwnershipById.Routes";
import { unitHandoverRoutes, unitHistoryRoutes } from "@/routes/admin/unit/UnitHandover.Routes";
import personRoutes from "@/routes/admin/person/Person.Routes";
import globalRoutes from "@/routes/global";
import overridesRoutes from "@/routes/global/overridesRoutes";
import { walkRouteLayers, type WalkedRegistration } from "../../ab-comparator/route-table";

export const MOUNTS = { admin: "/api/v1/admin", manager: "/api/v1/manager", global: "/api/v1/global" } as const;

/** The module's routers, by the file and export that build them (plan section 1.1). */
export const MODULE_ROUTERS: Array<[string, unknown]> = [
  ["routes/admin/building/Building.Routes.ts#buildingCoreRoutes", buildingCoreRoutes],
  ["routes/admin/building/Building.Routes.ts#managerBuildingCoreRoutes", managerBuildingCoreRoutes],
  ["routes/admin/building/Building.Routes.ts#branchCoreRoutes", branchCoreRoutes],
  ["routes/admin/building/BuildingBusinesses.Routes.ts#default", buildingBusinessesRoutes],
  ["routes/admin/unit/OwnershipUnderUnit.Routes.ts#default", ownershipUnderUnitRoutes],
  ["routes/admin/unit/OwnershipById.Routes.ts#default", ownershipByIdRoutes],
  ["routes/admin/unit/UnitHandover.Routes.ts#unitHandoverRoutes", unitHandoverRoutes],
  ["routes/admin/unit/UnitHandover.Routes.ts#unitHistoryRoutes", unitHistoryRoutes],
  // #108: the units router (Building.Routes.ts#buildingUnitsRoutes) and UnitCompany.Routes.ts are deleted - every
  // unit route is served by NestJS (src/areas/core/unit).
  // #105: the unit-type router is deleted - every unit-type route is served by NestJS (src/areas/core/unit-type).
  // #104: the facility router is deleted - every facility route is served by NestJS (src/areas/core/facility).
  ["routes/admin/person/Person.Routes.ts#default", personRoutes],
  // #153 (P3-1, M4 - the first money write): the Company overrides on the GLOBAL mount (src/routes/global/index.ts
  // `/selling`). Not core's, billing's - walked here because the write comparator takes every route's declared model
  // set from this inventory (run.ts INVENTORY), and the first Phase 3 write is compared like every Phase 2 one.
  ["routes/global/overridesRoutes.ts#default", overridesRoutes],
];

/** Registrations ON a module router that the plan (section 1.1) assigns to another area. */
export const CARVED_OUT: Record<string, string> = {
  "POST /api/v1/admin/persons/:personId/owner-login":
    "platform's: Person.Routes.ts:16 -> areas/platform/owner-login/owner-login.controller.ts (plan 1.1)",
};

/** The module's mount prefixes, for the neighbour net (a write under one of these, off the module's routers). */
export const MODULE_MOUNT_SEGMENTS = ["buildings", "branches", "units", "ownerships", "unit-types", "facilities", "persons"];

/** #153: the module's prefixes on the global mount, for the same neighbour net. */
export const GLOBAL_MOUNT_SEGMENTS = ["selling"];

/** A path under one of the module's mount prefixes, on any mount. */
export const MODULE_PREFIX_RE = new RegExp(
  `^((${MOUNTS.admin}|${MOUNTS.manager})/(${MODULE_MOUNT_SEGMENTS.join("|")})|${MOUNTS.global}/(${GLOBAL_MOUNT_SEGMENTS.join("|")}))(/|$)`,
);

export function buildApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ extended: true, limit: "50mb" }));
  app.use(MOUNTS.admin, adminRoutes);
  app.use(MOUNTS.manager, managerRoutes);
  app.use(MOUNTS.global, globalRoutes);
  return app;
}

export type ModuleWrite = {
  key: string;
  method: string;
  path: string;
  mount: "admin" | "manager" | "global";
  router: string;
  handler: string;
  middleware: string[];
};

const nameOf = (layer: unknown): string => {
  const l = layer as { name?: string; handle?: { name?: string } };
  const n = l.handle?.name || l.name || "";
  return n && n !== "<anonymous>" ? n : "<anonymous>";
};

export type Walk = {
  writes: ModuleWrite[];
  carvedOut: Array<{ key: string; reason: string }>;
  neighbours: string[];
  staleCarveOuts: string[];
};

export function walkModule(app: express.Express): Walk {
  const all: WalkedRegistration[] = walkRouteLayers(app as never);
  const routerName = new Map<unknown, string>(MODULE_ROUTERS.map(([n, r]) => [r, n]));
  const writes: ModuleWrite[] = [];
  const carvedOut: Walk["carvedOut"] = [];
  const neighbours: string[] = [];
  const mountRe = MODULE_PREFIX_RE;
  for (const r of all) {
    if (r.method === "GET" || r.method === "HEAD") continue;
    const key = `${r.method} ${r.path}`;
    const owner = r.routers[r.routers.length - 1];
    const router = routerName.get(owner);
    if (!router) {
      if (mountRe.test(r.path)) neighbours.push(key);
      continue;
    }
    if (CARVED_OUT[key]) {
      carvedOut.push({ key, reason: CARVED_OUT[key] });
      continue;
    }
    const mount = r.path.startsWith(`${MOUNTS.admin}/`) ? "admin" : r.path.startsWith(`${MOUNTS.manager}/`) ? "manager" : r.path.startsWith(`${MOUNTS.global}/`) ? "global" : null;
    if (!mount) throw new Error(`a module router is mounted outside admin, manager and global: ${key}`);
    const stack = (r.route.stack ?? []) as unknown[];
    writes.push({
      key,
      method: r.method,
      path: r.path,
      mount,
      router,
      handler: nameOf(stack[stack.length - 1]),
      middleware: stack.slice(0, -1).map(nameOf),
    });
  }
  const staleCarveOuts = Object.keys(CARVED_OUT).filter((k) => !carvedOut.some((c) => c.key === k));
  const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  writes.sort(byKey);
  carvedOut.sort(byKey);
  neighbours.sort();
  return { writes, carvedOut, neighbours, staleCarveOuts };
}
