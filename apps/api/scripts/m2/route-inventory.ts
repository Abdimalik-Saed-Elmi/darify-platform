/*
 * M2 STEP 1 — THE ROUTE INVENTORY, SPLIT BY METHOD FIRST AND THEN BY AGGREGATE.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/route-inventory.ts \
 *     [--out <report.json>]
 *
 * The owner, 25 November 2026 14:30: "Split by method, not only by aggregate — do not let a write
 * slip into a group because its route sits beside a read one."
 *
 * So METHOD is the first cut and it is taken from Express itself, not from a path convention. A
 * route is a READ only if the method Express registered is GET. `/buildings/:id/archive` is a POST
 * and sits beside six GETs in the same file; a grouping by path would have swept it in.
 *
 * It mounts THE APPLICATION'S OWN ROUTERS, at the prefixes `src/index.ts` mounts them at, and walks
 * the compiled router stack with the test-support walker the characterisation suites already use.
 * Nothing here re-describes the route table; it reads it.
 *
 * WHAT IT DELIBERATELY DOES NOT DO: decide which routes M2 compares. It reports. A group that
 * cannot be migrated is still in the inventory with a reason, because `unreached` is part of M2's
 * verdict and a route left out of the inventory would be unreachable and invisible at once.
 *
 * Exit 0 = the inventory was taken. 2 = it could not be taken; never 0 with an empty table. An Express walk that finds no
 * route is not an error once NestJS serves them all (ADR-060). It is refused when a router failed to load, when a mount's file
 * exports something that is not a router (the walker would find no route in it), and when NestJS has no route either.
 *
 * #104 - A READ THAT MOVED TO NESTJS IS STILL A READ. Once GET routes leave Express (src/routes/nest/
 * ported-routes.ts), the Express walk alone would shrink the read set - the coverage gate's denominator -
 * by every read ported, as if the route had been deleted. So the gateway is booted on a bare app with the
 * production handover (PortedRoutesModule) and ITS registrations are read too, never listed: each GET it
 * serves is a read here, with `servedBy: "nest"` in `nestServed`. Writes keep their meaning (the Express
 * walk: core-writes/inventory.ts cross-checks writesExcluded against its own Express walk); the writes Nest
 * serves are listed in `nestServed` beside the reads.
 */
import fs from "fs";
import path from "path";
import express from "express";
import { listRoutes, type ListedRoute } from "@/test-support/express-routes";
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

/*
 * The mounts, copied from src/index.ts's own `app.use` calls rather than guessed. If index.ts gains
 * a router and this list does not, the inventory under-reports — so the count is checked against a
 * grep of index.ts at the end, and a mismatch is a refusal, not a warning.
 *
 * null in place of the router file: the mount has no Express router left (ADR-060). It is not walked on Express, and the
 * routes NestJS serves are still placed under its path. A file that is named and does not load is still a failure.
 */
const MOUNTS: Array<[string, string | null]> = [
  ["/api/v1/auth", null],
  ["/api/v1/settings", "@/routes/settings/settings.Routes"],
  ["/api/v1/global", null],
  ["/api/v1/admin", null],
  ["/api/v1/manager", null],
  ["/api/v1/tenant", null],
  ["/api/v1/property-owner", null],
  ["/api/v1/utility", null],
  ["/api/v1/webhooks/hormuud", null],
  ["/api/v1/webhooks/waafipay", null],
  ["/api/v1/webhooks/waafipay/platform", null],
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

/** #104: what the NestJS gateway serves, read from its own router after booting it with the production handover. */
async function nestServedRoutes(): Promise<RouteRegistration[]> {
  const { registerHandover } = await import("@/gateway/handover");
  const { PortedRoutesModule } = await import("@/routes/nest/ported-routes");
  // Swagger's own page (/docs) is no route of the product: this inventory is taken with it off, whatever the machine's setting.
  process.env.API_DOCS = "off";
  const { createGateway } = await import("@/gateway/create-gateway");
  const bare = express();
  registerHandover(bare, { modules: [PortedRoutesModule.register({ front: [] })], errorHandler: (err, _req, _res, next) => next(err) });
  const gateway = await createGateway(bare as never, { logger: false });
  try {
    // Distinct METHOD + path: Express 5's router holds some of Nest's registrations twice over (serve-aggregate.ts).
    const table = enumerateRouteTable(gateway.getHttpAdapter().getInstance() as never);
    return [...new Map(table.map((r) => [`${r.method} ${r.path}`, r])).values()].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  } finally {
    await gateway.close();
  }
}

async function main(): Promise<void> {
  const rows: Row[] = [];
  const failures: Array<{ mount: string; module: string; why: string }> = [];

  for (const [mount, mod] of MOUNTS) {
    if (mod === null) continue;
    let router: unknown;
    try {
      const imported = (await import(mod)) as { default?: unknown };
      router = imported.default ?? imported;
    } catch (e) {
      failures.push({ mount, module: mod, why: (e as Error).message.split("\n")[0] });
      continue;
    }
    if (!Array.isArray((router as { stack?: unknown } | null)?.stack)) die(`${mod}, mounted at ${mount}, exports no Express router, so its routes cannot be read`);
    let listed: ListedRoute[] = [];
    try {
      listed = listRoutes(router as never);
    } catch (e) {
      failures.push({ mount, module: mod, why: `listRoutes threw: ${(e as Error).message.split("\n")[0]}` });
      continue;
    }
    for (const r of listed) {
      const full = `${mount}${r.path === "/" ? "" : r.path}` || "/";
      const method = r.method.toUpperCase();
      // ONE ROUTE PER METHOD + PATH. Security #26 (Manager.Routes.ts) registers a guard on four POS paths ahead
      // of the router that serves them - GET /pos/tenant-units/:tenantId, GET and POST /pos/ledger/:tenantId...,
      // POST /pos/sales: the same route twice in Express's stack, one request. Counted twice, the read set (the
      // coverage gate's denominator) would hold a path twice; the 452 is distinct reads.
      if (rows.some((x) => x.method === method && x.path === full)) continue;
      rows.push({ method, path: full, mount, group: aggregateOf(mount, full) });
    }
  }

  // ADR-060: an Express app with no route left is not an error. One whose routers did not load looks the same, and is.
  if (!rows.length && failures.length) die("no route enumerated on Express, and a router failed to load, so the inventory would be wrong", failures);

  // #104: the reads NestJS serves. One also registered on Express would be live twice - a refusal, not a count.
  let nest: RouteRegistration[];
  try {
    nest = await nestServedRoutes();
  } catch (e) {
    die(`the NestJS gateway could not be booted to read its routes: ${(e as Error).message.split(String.fromCharCode(10))[0]}`);
  }
  if (!rows.length && !nest.length) die("no routes enumerated at all, on Express or on NestJS, so the inventory would be empty and wrong", failures);
  const onExpress = new Set(rows.map((r) => `${r.method} ${r.path}`));
  const twice = nest.filter((r) => onExpress.has(`${r.method} ${r.path}`));
  if (twice.length) die(`registered on Express AND served by NestJS: ${twice.map((r) => `${r.method} ${r.path}`).join(", ")}`);
  for (const r of nest.filter((x) => x.method === "GET")) {
    const mount = MOUNTS.map(([m]) => m).filter((m) => r.path.startsWith(`${m}/`) || r.path === m).sort((a, b) => b.length - a.length)[0];
    if (!mount) die(`NestJS serves ${r.method} ${r.path}, under no mount this inventory knows`);
    rows.push({ method: "GET", path: r.path, mount, group: aggregateOf(mount, r.path) });
  }

  /*
   * THE MOUNT LIST IS CHECKED AGAINST index.ts, because a router mounted there and missing here
   * would silently shrink M2's scope - and a route outside the inventory is both unreached and
   * invisible, which is the one combination the verdict cannot see.
   */
  // P2-03: the mounts moved, unchanged, from src/index.ts into src/legacy-express-app.ts (the app factory
  // the NestJS gateway serves). A file with no mount at all would make this check pass on nothing, so it dies.
  const indexSrc = fs.readFileSync(path.join(__dirname, "..", "..", "src", "legacy-express-app.ts"), "utf8");
  const mountedInIndex = [...indexSrc.matchAll(/app\.use\(\s*"(\/api\/v1\/[^"]+)"/g)].map((m) => m[1]);
  if (!mountedInIndex.length) die("src/legacy-express-app.ts mounts nothing under /api/v1, so the mount cross-check would check nothing");
  const missing = mountedInIndex.filter((m) => !MOUNTS.some(([mm]) => mm === m));
  if (missing.length) die(`src/index.ts mounts ${missing.join(", ")} and this inventory does not`);
  // A mount with no Express router left is not walked above. Were it mounted on Express all the same, its routes would be
  // missing from this list and from the "on Express AND NestJS" refusal, so that is refused here.
  const stillMounted = MOUNTS.filter(([m, mod]) => mod === null && mountedInIndex.includes(m)).map(([m]) => m);
  if (stillMounted.length) die(`this inventory says no Express router is left under ${stillMounted.join(", ")}, and src/legacy-express-app.ts still mounts one there`);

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
    mountsThatFailedToLoad: failures,
    groups: groupRows,
    writesExcluded: writes.map((r) => `${r.method} ${r.path}`).sort(),
    nestServed: nest.map((r) => ({ route: `${r.method} ${r.path}`, servedBy: "nest", counted: r.method === "GET" ? "reads" : "not in writesExcluded (Express walk only)" })),
  };

  if (OUT) {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n", "utf8");
  }

  process.stderr.write(
    `m2-route-inventory: ${rows.length} registrations - ` +
      [...byMethod.entries()].map(([m, n]) => `${m} ${n}`).join(", ") +
      `\n  READS: ${reads.length} across ${groupRows.length} group(s). WRITES EXCLUDED: ${writes.length}.\n` +
      (failures.length ? `  ${failures.length} mount(s) failed to load - see the report\n` : "") +
      (OUT ? `  report: ${OUT}\n` : ""),
  );
  for (const g of groupRows.slice(0, 40)) {
    process.stderr.write(`    ${String(g.reads).padStart(3)}  ${g.group}\n`);
  }
  process.exit(0);
}

main().catch((e) => die(`threw: ${(e as Error).message.split("\n")[0]}`));
