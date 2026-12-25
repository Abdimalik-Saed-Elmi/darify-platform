/*
 * M2 STEP 1 — THE ROUTE INVENTORY, SPLIT BY METHOD FIRST AND THEN BY AGGREGATE.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/route-inventory.ts \
 *     [--out <report.json>]
 *
 * The owner, 25 November 2026 14:30: "Split by method, not only by aggregate — do not let a write
 * slip into a group because its route sits beside a read one."
 *
 * So METHOD is the first cut and it is taken from the router itself, not from a path convention. A
 * route is a READ only if the method registered is GET. `/buildings/:id/archive` is a POST
 * and sits beside six GETs in the same file; a grouping by path would have swept it in.
 *
 * It boots THE GATEWAY AS IT SHIPS (ADR-060: NestJS serves every route) and reads the registrations of its router.
 * Nothing here re-describes the route table; it reads it.
 *
 * WHAT IT DELIBERATELY DOES NOT DO: decide which routes M2 compares. It reports. A group that
 * cannot be migrated is still in the inventory with a reason, because `unreached` is part of M2's
 * verdict and a route left out of the inventory would be unreachable and invisible at once.
 *
 * Exit 0 = the inventory was taken. 2 = it could not be taken; never 0 with an empty table. It is refused when the gateway does
 * not start or serves no route, when a route is under no mount named below, and when an Express app still holds a route or a
 * router, since what it served would be missing from this list.
 *
 * `nestServed` lists every route, reads and writes. `writesExcluded` is the writes left on Express: none, since any is refused.
 * core-writes/inventory.ts and src/test-support/pg-save-routes.ts compare it with walks of their own.
 */
import fs from "fs";
import path from "path";
import { listRoutes } from "@/test-support/express-routes";
import { enumerateRouteTable, type RouteRegistration } from "../ab-comparator/route-table";

type Row = { method: string; path: string; mount: string; group: string };

const OUT = (() => {
  const i = process.argv.indexOf("--out");
  return i >= 0 ? process.argv[i + 1] : null;
})();

function die(why: string, detail: unknown = null): never {
  process.stdout.write(JSON.stringify({ gate: "m2-route-inventory", ran: false, why, detail }, null, 2) + "\n");
  process.stderr.write(`m2-route-inventory: CANNOT RUN - ${why}\n`);
  process.exit(2);
}

/** The mounts of the product. A route NestJS serves under none of them is a refusal, so a new mount is named here. */
const MOUNTS = [
  "/api/v1/auth",
  "/api/v1/settings",
  "/api/v1/global",
  "/api/v1/admin",
  "/api/v1/manager",
  "/api/v1/tenant",
  "/api/v1/property-owner",
  "/api/v1/utility",
  "/api/v1/webhooks/hormuud",
  "/api/v1/webhooks/waafipay",
  "/api/v1/webhooks/waafipay/platform",
];

/**
 * The aggregate a route belongs to: the first path segment after the mount that is not a parameter.
 * Derived from the path, never hand-listed, so a new route lands in a group without anyone
 * remembering to add it.
 */
function aggregateOf(mount: string, routePath: string): string {
  const rest = routePath.slice(mount.length).replace(/^\/+/, "");
  const first = rest.split("/").find((s) => s && !s.startsWith(":"));
  const area = mount.replace("/api/v1/", "").replace(/\//g, "-");
  return first ? `${area}/${first}` : `${area}/_root`;
}

type ExpressApp = { _router?: { stack: Array<{ name: string; handle: { stack?: unknown[] } }> } };

/** What an Express app holds beyond /health: its routes, and its routers whether or not they have a route. */
function leftOn(what: string, app: ExpressApp): string[] {
  if (!app._router) die(`${what} has no router to read, so nothing is known of what it serves`);
  const routes = listRoutes(app._router as never).map((r) => `${r.method} ${r.path}`);
  if (!routes.includes("GET /health")) die(`${what} serves no GET /health, so this is not the app the inventory means to read`, routes);
  const routers = app._router.stack.filter((layer) => layer.handle.stack || layer.name === "mounted_app").map((layer) => `a router (${layer.name})`);
  return [...routes.filter((r) => r !== "GET /health"), ...routers];
}

/** What the gateway serves, read from its own router after booting it as src/index.ts does. */
async function servedRoutes(): Promise<RouteRegistration[]> {
  // Swagger's own page (/docs) is no route of the product: this inventory is taken with it off, whatever the machine's setting.
  process.env.API_DOCS = "off";
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { handoverOf } = await import("@/gateway/handover");
  const { createGateway } = await import("@/gateway/create-gateway");
  const { app } = createLegacyExpressApp();
  const left = [...leftOn("the Express app", app as unknown as ExpressApp), ...leftOn("the gateway's last step", handoverOf(app)?.lastStep as unknown as ExpressApp)];
  if (left.length) die(`Express still serves: ${left.join(", ")}`);
  const gateway = await createGateway(app as never, { logger: false });
  try {
    // Distinct METHOD + path: Express 5's router holds some of Nest's registrations twice over (serve-aggregate.ts).
    const table = enumerateRouteTable(gateway.getHttpAdapter().getInstance() as never);
    return [...new Map(table.map((r) => [`${r.method} ${r.path}`, r])).values()].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  } finally {
    await gateway.close();
  }
}

async function main(): Promise<void> {
  let served: RouteRegistration[];
  try {
    served = await servedRoutes();
  } catch (e) {
    die(`the NestJS gateway could not be booted to read its routes: ${(e as Error).message.split(String.fromCharCode(10))[0]}`);
  }
  if (!served.length) die("NestJS serves no route at all, so the inventory would be empty and wrong");
  const all: Row[] = served.map((r) => {
    const mount = MOUNTS.filter((m) => r.path.startsWith(`${m}/`) || r.path === m).sort((a, b) => b.length - a.length)[0];
    if (!mount) die(`NestJS serves ${r.method} ${r.path}, under no mount this inventory knows`);
    return { ...r, mount, group: aggregateOf(mount, r.path) };
  });
  const rows = all.filter((r) => r.method === "GET");

  const byMethod = new Map<string, number>();
  for (const r of rows) byMethod.set(r.method, (byMethod.get(r.method) ?? 0) + 1);

  const reads = rows.filter((r) => r.method === "GET");
  const writes = rows.filter((r) => r.method !== "GET");

  const groups = new Map<string, Row[]>();
  for (const r of reads) {
    if (!groups.has(r.group)) groups.set(r.group, []);
    groups.get(r.group)!.push(r);
  }
  const groupRows = [...groups.entries()]
    .map(([group, rs]) => ({ group, reads: rs.length, paths: rs.map((r) => `${r.method} ${r.path}`).sort() }))
    .sort((a, b) => b.reads - a.reads || a.group.localeCompare(b.group));

  const report = {
    gate: "m2-route-inventory",
    ran: true,
    takenAt: new Date().toISOString(),
    totals: {
      registrations: rows.length,
      byMethod: Object.fromEntries([...byMethod.entries()].sort((a, b) => b[1] - a[1])),
      reads: reads.length,
      writes: writes.length,
      readGroups: groupRows.length,
    },
    mountsThatFailedToLoad: [],
    groups: groupRows,
    writesExcluded: writes.map((r) => `${r.method} ${r.path}`).sort(),
    nestServed: served.map((r) => ({ route: `${r.method} ${r.path}`, servedBy: "nest", counted: r.method === "GET" ? "reads" : "not in writesExcluded (Express walk only)" })),
  };

  if (OUT) {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n", "utf8");
  }

  process.stderr.write(
    `m2-route-inventory: ${rows.length} registrations - ` +
      [...byMethod.entries()].map(([m, n]) => `${m} ${n}`).join(", ") +
      `\n  READS: ${reads.length} across ${groupRows.length} group(s). WRITES EXCLUDED: ${writes.length}.\n` +
      (OUT ? `  report: ${OUT}\n` : ""),
  );
  for (const g of groupRows.slice(0, 40)) {
    process.stderr.write(`    ${String(g.reads).padStart(3)}  ${g.group}\n`);
  }
  process.exit(0);
}

main().catch((e) => die(`threw: ${(e as Error).message.split("\n")[0]}`));
