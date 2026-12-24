import fs from "fs";
import path from "path";
import { Router, type Express } from "express";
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
 * by walking the REAL router - so the estimate rests on the router itself rather than on text. (ADR-060: the admin router is
 * gone; what is walked is the whole Express app, for anything it still answers under /api/v1/admin.)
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

import { movedAdminRoutes } from "@/gateway/moved-routes";
import { listRoutesUnder } from "@/test-support/express-routes";
import { judgePmGating, NEVER_GATED_MOUNTS, PM_GATED_MOUNTS, under } from "@/platform/access/pm-write-gate";

const ADMIN_MOUNT = "/api/v1/admin";
const expressApp = async (): Promise<Express> => (await import("@/legacy-express-app")).createLegacyExpressApp().app;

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
    const app = await expressApp();
    const all = listRoutesUnder(app, ADMIN_MOUNT);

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

    // ADR-060 moved the last of them to NestJS (/utility-companies, /bulk-utility-bills and the payment form's read), so none may
    // stand on Express: one that comes back fails here. The deals of a sale were the last routes of the admin mount, so the walk
    // finds none at all there now. That it would find one is shown with a route planted on the same app.
    const planted = Router().use("/leases", Router().post("/:leaseId", (_req, res) => void res.end()));
    const beside = listRoutesUnder(app.use(ADMIN_MOUNT, planted), ADMIN_MOUNT);
    expect(beside.map((r) => `${r.method.toUpperCase()} ${r.path}`)).toEqual([...all.map((r) => `${r.method.toUpperCase()} ${r.path}`), "POST /leases/:leaseId"]);
    expect(all.map((r) => `${r.method} ${r.path}`)).toEqual([]);
    expect(pm.map((r) => `${r.method} ${r.path}`)).toEqual([]);
    // The pin, where they are now: the route inventory (kept current by CI) names PM's reads and writes on NestJS.
    const inventory = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../scripts/m2/route-inventory.json"), "utf8")) as { nestServed: Array<{ route: string }> };
    const onNest = inventory.nestServed
      .map((r) => r.route.split(" "))
      .filter(([, to]) => to.startsWith("/api/v1/admin/") && PM_PREFIXES.some((x) => under(to.slice("/api/v1/admin".length), x)));
    console.log(`on NestJS: ${onNest.length} PM routes, ${onNest.filter(([method]) => method !== "GET").length} WRITE`);
    expect(onNest.length).toBeGreaterThan(0);
    expect(onNest.filter(([method]) => method !== "GET").length).toBeGreaterThan(0);
  }, 120_000);
});

/**
 * THE GATE, AGAINST THE REAL ROUTER (the owner, 16 November 2026, 20:30, ruling 2: "Buy it", and
 * "do not take the four-hour saving... seven hours to read them one at a time is the cheapest
 * insurance in this plan").
 *
 * `pm-write-gate.test.ts` proves the JUDGEMENT fails when it should, with planted routes. This proves
 * the judgement is pointed at the thing that ships: every route express really mounts, with the gate
 * express really runs. A pure function nobody feeds the real router is the same mistake as a proof
 * the runner never runs.
 */
describe("the PM write gate, on the router that ships", () => {
  it("every PM write route is gated, and NO core route is - both directions, from the real router", async () => {
    const all = listRoutesUnder(await expressApp(), ADMIN_MOUNT);
    const listed = all.map((r) => ({
      method: r.method,
      path: r.path ?? "",
      // Mount-aware on purpose: several of these routers are the SAME express instance mounted at more
      // than one path, so "the chain contains a gate" is not the same question as "the gate applies
      // here". Ask whether this route is under the mount the gate it found was created for.
      gated: r.chain.some((fn) => {
        const mount = (fn as { pmWriteGate?: string }).pmWriteGate;
        return typeof mount === "string" && under(r.path ?? "", mount);
      }),
    }));

    const judgement = judgePmGating(listed);
    if (!judgement.ok) {
      for (const m of judgement.missing) console.log(`  UNGATED PM WRITE  ${m}`);
      for (const o of judgement.overreach) console.log(`  GATED CORE ROUTE  ${o}`);
    }
    expect(judgement.overreach, "a gated core route is an association-only company losing a screen it paid for").toEqual([]);
    expect(judgement.missing, "a PM write route with no gate is Property Management writable by a company that does not hold it").toEqual([]);

    const gated = listed.filter((r) => r.gated);
    const gatedWrites = gated.filter((r) => r.method.toUpperCase() !== "GET");
    console.log(`the gate covers ${gated.length} routes (${gatedWrites.length} write) across ${PM_GATED_MOUNTS.length} mounts; ${NEVER_GATED_MOUNTS.length} mounts are asserted never gated`);
    // ADR-060 moved the last gated write to NestJS (the saves of /leases), so none may stand on Express: one that comes
    // back is a failure even when it is gated. The gate itself is proved on NestJS by the save-route groups, which send
    // every save as the admin of a Company without Property Management (src/business/pm/save-routes).
    expect(gatedWrites.map((r) => `${r.method} ${r.path}`)).toEqual([]);
    // That the walk found none is not that there are none. Every gated mount that ever had a write has one on NestJS today:
    // the route inventory (scripts/m2/route-inventory.json, kept current by CI) names what NestJS serves, whichever pull
    // request moved it. The two mounts left over only ever had reads.
    const inventory = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../scripts/m2/route-inventory.json"), "utf8")) as { nestServed: Array<{ route: string }> };
    const nestWrites = inventory.nestServed
      .map((r) => r.route.split(" "))
      .filter(([method, to]) => method !== "GET" && to.startsWith("/api/v1/admin/"))
      .map(([, to]) => to.slice("/api/v1/admin".length));
    expect(PM_GATED_MOUNTS.filter((m) => !nestWrites.some((to) => under(to, m)))).toEqual(["/unit-assignments", "/tenants/:tenantId/leases"]);
    // And the lanes' own lists (ADR-060) name a write under each mount whose writes the lanes moved.
    const movedWrites = movedAdminRoutes().filter((r) => !r.startsWith("GET ")).map((r) => r.split(" ")[1]);
    expect(movedWrites.filter((to) => PM_GATED_MOUNTS.some((m) => under(to, m))).length).toBeGreaterThan(0);

    /*
     * /branches BY NAME, because it is his ruling of this evening and not an inference - and because
     * running it against the real router found that two of his rulings collide on five routes.
     *
     * Ruling 1, 20:30: "A branch groups buildings, and buildings belong to all three businesses...
     * Leave all 16 writes ungated."
     * Ruling of 18:45: maintenance is Property Management, "because a maintenance request lives on a
     * unit that is let to a tenant".
     *
     * The 16 was counted off my own prefix census, which lumped `/branches/:branchId/maintenance-
     * requests` in with the branch itself. So 5 of "his 16" are maintenance writes reached through a
     * branch path, and the two rulings point opposite ways on them.
     *
     * I gated the 5 and left the 11, because maintenance data is Property Management's data whichever
     * path reaches it, and leaving a second door open to it would be the hole the gate exists to
     * close. It is one line for him to reverse, and it is in TO-OWNER as a question rather than
     * buried here as a decision.
     */
    const BRANCH_STRUCTURE = ["/branches", "/branches/:branchId/users", "/branches/:branchId/reports", "/branches/:branchId/units"];
    const structure = listed.filter((r) => BRANCH_STRUCTURE.some((m) => under(r.path ?? "", m)) && !under(r.path ?? "", "/branches/:branchId/maintenance-requests"));
    // ADR-060: they left Express; the ruling is proved on NestJS now, by a Company without the Module (src/business/pm/save-routes/auth-users-save-routes.postgres.test.ts).
    expect(structure.map((r) => `${r.method} ${r.path}`), "the /branches routes left Express").toEqual([]);
    expect(movedAdminRoutes().filter((r) => !r.startsWith("GET ") && under(r.split(" ")[1], "/branches/:branchId/users")), "the /branches writes he ruled on, on NestJS").toEqual([
      "POST /branches/:branchId/users",
      "PUT /branches/:branchId/users/:userId",
      "DELETE /branches/:branchId/users/:userId",
    ]);
    expect(structure.filter((r) => r.gated).map((r) => `${r.method} ${r.path}`), "Leave all 16 writes ungated - the branch structure, at least").toEqual([]);
    const branchMaintenance = listed.filter((r) => under(r.path ?? "", "/branches/:branchId/maintenance-requests") && r.method.toUpperCase() !== "GET");
    console.log(`the collision: ${branchMaintenance.length} maintenance writes under a /branches path, gated as PM (his 18:45 ruling) rather than left open (his 20:30 count of 16)`);
  }, 120_000);
});
