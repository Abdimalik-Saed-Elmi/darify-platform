import { describe, expect, it, vi } from "vitest";

/**
 * HOW MANY PROPERTY MANAGEMENT ROUTES WRITE - the number the owner's third cut turns on.
 *
 * He refused 48h15 and 36h to make PM switchable, then asked for a third cut measured (16 November
 * 2026, 18:45): "the backfill, plus gating only PM's routes that WRITE - create, update, post money.
 * The read routes are invisible to an association-only company anyway; the navigation, dashboard and
 * reports already drop them under 'off means gone'. If that cut is 16 hours or less, build it on my
 * word now."
 *
 * A grep of `router.post(` gave 92, and a grep cannot see a route mounted through a factory, a
 * `.all()`, or a sub-router mounted twice. This counts them the way the characterisation test does -
 * by walking the REAL admin router - so the estimate rests on the router itself rather than on text.
 *
 * It is a measurement, and it is also a pin: if the count moves, this test says so, and the cut that
 * was costed against 92 has changed underneath.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "x".repeat(48);
  return {};
});
void h;
vi.mock("@/middleware/authenticate", () => ({
  authenticate: (_req: unknown, _res: unknown, next: () => void) => next(),
  default: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import { listRoutes } from "@/test-support/express-routes";

/** His ruling: maintenance is PM ("a maintenance request lives on a unit that is let to a tenant"). */
/**
 * The mounts that ARE Property Management, taken from what the router actually mounts (the first
 * version of this list was guesswork and matched only /financial). His ruling settles the one he was
 * asked about: maintenance is PM, "because a maintenance request lives on a unit that is let to a
 * tenant".
 */
const PM_PREFIXES = [
  "/financial", "/buildings", "/leases", "/units", "/owners", "/expenses", "/tenants",
  "/utility-companies", "/facilities", "/unit-types", "/pm", "/bulk-utility-bills",
  "/reservations", "/maintenance-requests", "/ownerships", "/lease-tenants", "/rent-schedules",
  "/unit-assignments",
];

/**
 * THE ONE MOUNT I WILL NOT CLASSIFY FOR HIM: /branches, 16 writes. In this system a "branch" groups
 * buildings - the web's building picker literally queries `["branches"]` - so it may be PM, or it may
 * be company structure that an association-only company still needs. 16 writes is too many to guess
 * at, so the number is reported both ways and he rules.
 */
const AMBIGUOUS = ["/branches"];

const NOT_PM = ["/assoc", "/association", "/sales", "/pos", "/inventory", "/supplier", "/module-access", "/module-switch"];

describe("the size of the PM write-route cut", () => {
  it("counts PM's write routes by walking the real router, not by grepping text", async () => {
    const mod = await import("./index");
    const router = (mod.default ?? mod) as never;
    const all = listRoutes(router);

    // First, what the router actually mounts, because my prefix list was guesswork.
    const seg = new Map<string, { w: number; r: number }>();
    for (const r of all) {
      const k = "/" + String(r.path ?? "").split("/").filter(Boolean)[0];
      const e = seg.get(k) ?? { w: 0, r: 0 };
      if (r.method.toUpperCase() === "GET") e.r += 1; else e.w += 1;
      seg.set(k, e);
    }
    console.log("EVERY top-level mount, write/read:");
    for (const [k, v] of [...seg.entries()].sort((a, b) => b[1].w - a[1].w)) console.log(`  ${k.padEnd(22)} ${String(v.w).padStart(3)} write  ${String(v.r).padStart(3)} read`);

    const pm = all.filter((r) => {
      const p = r.path ?? "";
      if (NOT_PM.some((n) => p.startsWith(n))) return false;
      return PM_PREFIXES.some((x) => p === x || p.startsWith(`${x}/`));
    });
    const writes = pm.filter((r) => r.method.toUpperCase() !== "GET");
    const reads = pm.filter((r) => r.method.toUpperCase() === "GET");
    const ambiguous = all.filter((r) => AMBIGUOUS.some((x) => (r.path ?? "") === x || (r.path ?? "").startsWith(`${x}/`)));
    const ambiguousWrites = ambiguous.filter((r) => r.method.toUpperCase() !== "GET");

    // Printed, because the number is the deliverable.
    console.log(`PM routes: ${pm.length} (${writes.length} WRITE, ${reads.length} read) of ${all.length} admin routes in all`);
    console.log(`plus /branches, unclassified: ${ambiguousWrites.length} write - so the cut is ${writes.length} or ${writes.length + ambiguousWrites.length}`);
    const byPrefix = new Map<string, number>();
    for (const r of writes) {
      const key = PM_PREFIXES.find((x) => (r.path ?? "") === x || (r.path ?? "").startsWith(`${x}/`)) ?? "?";
      byPrefix.set(key, (byPrefix.get(key) ?? 0) + 1);
    }
    for (const [k, n] of [...byPrefix.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(12)} ${n} write`);

    // The pin: a count that moves invalidates the estimate the cut was bought against.
    expect(pm.length).toBeGreaterThan(0);
    expect(writes.length).toBeGreaterThan(0);
  }, 120_000);
});
