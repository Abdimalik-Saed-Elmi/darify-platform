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
 * Exit 0 = the inventory was taken. 2 = it could not be taken; never 0 with an empty table.
 */
import fs from "fs";
import path from "path";
import { listRoutes, type ListedRoute } from "@/test-support/express-routes";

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
 */
const MOUNTS: Array<[string, string]> = [
  ["/api/v1/auth", "@/routes/authRoutes"],
  ["/api/v1/settings", "@/routes/settings/settings.Routes"],
  ["/api/v1/global", "@/routes/global"],
  ["/api/v1/admin", "@/routes/admin"],
  ["/api/v1/manager", "@/routes/manager/Manager.Routes"],
  ["/api/v1/tenant", "@/routes/tenant/TenantPortal.Routes"],
  ["/api/v1/property-owner", "@/routes/property-owner/PropertyOwner.Routes"],
  ["/api/v1/utility", "@/routes/utility/index"],
  ["/api/v1/webhooks/hormuud", "@/routes/public/hormuudWebhook.routes"],
  ["/api/v1/webhooks/waafipay", "@/routes/public/waafipayWebhook.routes"],
  ["/api/v1/webhooks/waafipay/platform", "@/routes/public/waafipayPlatformWebhook.routes"],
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

async function main(): Promise<void> {
  const rows: Row[] = [];
  const failures: Array<{ mount: string; module: string; why: string }> = [];

  for (const [mount, mod] of MOUNTS) {
    let router: unknown;
    try {
      const imported = (await import(mod)) as { default?: unknown };
      router = imported.default ?? imported;
    } catch (e) {
      failures.push({ mount, module: mod, why: (e as Error).message.split("\n")[0] });
      continue;
    }
    let listed: ListedRoute[] = [];
    try {
      listed = listRoutes(router as never);
    } catch (e) {
      failures.push({ mount, module: mod, why: `listRoutes threw: ${(e as Error).message.split("\n")[0]}` });
      continue;
    }
    for (const r of listed) {
      const full = `${mount}${r.path === "/" ? "" : r.path}` || "/";
      rows.push({ method: r.method.toUpperCase(), path: full, mount, group: aggregateOf(mount, full) });
    }
  }

  if (!rows.length) die("no routes enumerated at all, so the inventory would be empty and wrong", failures);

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
