/**
 * F3 (Phase 3 parallel-work kit): THE ROUTE-STACK DUMP of the NestJS composition root, run unchanged on the commit
 * before the binder split and on the commit after it. The two JSON files must be byte-identical.
 *
 * What it records, in order:
 *   1. `imports`  - the Modules PortedRoutesModule.register() composes, in order;
 *   2. `gateway`  - every path-less step configure() puts on the gateway's own Express instance (gateway.use), in
 *                   order: the :param templates it guards and, for each template, the chain a raw (undecodable)
 *                   segment meets and the chain a decodable one would meet;
 *   3. `consumer` - every consumer.apply(chain).forRoutes(...) binding, in order: each route's path and method, and
 *                   the chain bound to it;
 *   4. `stack`    - the REAL gateway (createGateway + registerHandover, as ported-routes.test.ts boots it): every layer
 *                   of its Express router, in order - name, route path and methods where the layer has a route.
 * A chain is written as its middleware, in order, by name (and by what built it: authorize(...), checkRole(...),
 * requireModule's moduleGate, requirePmForWrites' mount), plus the id of the chain INSTANCE (numbered by first
 * sight), so two bindings that shared one chain (one rate-limiter window) before must share one after.
 *
 * No database: @/lib/prisma throws on any read, as in ported-routes.test.ts. Nothing here answers a request.
 * Output: the path in F3_DUMP_OUT.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "f3-route-stack-dump-secret-at-least-32-characters";
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => { throw new Error(`f3 dump: no database (read of prisma.${String(p)})`); } }),
}));
vi.mock("@/middlewares/auth", async (importOriginal) => {
  const m = await importOriginal<typeof import("@/middlewares/auth")>();
  return { ...m, authorize: (...roles: Parameters<typeof m.authorize>) => Object.assign(m.authorize(...roles), { f3: `authorize(${roles.join(",")})` }) };
});
vi.mock("@/middlewares/roles", async (importOriginal) => {
  const m = await importOriginal<typeof import("@/middlewares/roles")>();
  return { ...m, checkRole: (roles: Parameters<typeof m.checkRole>[0]) => Object.assign(m.checkRole(roles), { f3: `checkRole(${roles.join(",")})` }) };
});
vi.mock("@/gateway/undecodable-param", async (importOriginal) => {
  const m = await importOriginal<typeof import("@/gateway/undecodable-param")>();
  return {
    ...m,
    undecodableParamOf: (chain: Parameters<typeof m.undecodableParamOf>[0], templates: readonly string[]) =>
      Object.assign(m.undecodableParamOf(chain, templates), { f3: { chain, templates: [...templates] } }),
  };
});

import fs from "fs";
import http from "http";
import net from "net";
import express from "express";
import { createGateway } from "@/gateway/create-gateway";
import { registerHandover, type LegacyErrorHandler } from "@/gateway/handover";
import { PortedRoutesModule, type PortedRoutesInput } from "@/routes/nest/ported-routes";

type AnyFn = ((...a: unknown[]) => unknown) & Record<string, unknown>;
type NodeMw = (req: http.IncomingMessage, res: http.ServerResponse, next: (err?: unknown) => void) => void;

const PROBED = Symbol("f3-probed");
/** The one `front` step: it reads the legacy chain's own Express 4 stack and stops the request there. */
function f3FrontProbe(req: express.Request, _res: express.Response, _next: express.NextFunction) {
  const stack = ((req.app as unknown as { _router: { stack: Array<{ name: string; handle: AnyFn }> } })._router.stack ?? []).map((l) => {
    const h = l.handle;
    const tags = [h.f3, h.moduleGate !== undefined ? `moduleGate=${JSON.stringify(h.moduleGate)}` : "", h.pmWriteGate !== undefined ? `pmWriteGate=${String(h.pmWriteGate)}` : ""]
      .filter(Boolean)
      .join(" ");
    return tags ? `${l.name} [${tags}]` : l.name;
  });
  (req as unknown as Record<symbol, unknown>)[PROBED] = stack;
}

const authenticate = Object.assign(function f3Authenticate(_req: express.Request, _res: express.Response, next: express.NextFunction) { next(); }, {});
const input: PortedRoutesInput = { front: [f3FrontProbe as express.RequestHandler], authenticate };

const chainIds = new Map<unknown, number>();
const idOf = (fn: unknown) => {
  if (!chainIds.has(fn)) chainIds.set(fn, chainIds.size + 1);
  return chainIds.get(fn)!;
};

/** Runs a chain on a real Node request for `url` and returns the legacy stack the probe saw. */
function probe(chain: NodeMw, url: string, method = "GET"): string[] | string {
  const req = new http.IncomingMessage(new net.Socket());
  req.url = url;
  req.method = method;
  req.headers = { host: "f3.local" };
  const res = new http.ServerResponse(req);
  let passed = "";
  chain(req, res, (err) => (passed = err ? `next(err: ${(err as Error).message})` : "next()"));
  return ((req as unknown as Record<symbol, unknown>)[PROBED] as string[] | undefined) ?? `probe not reached (${passed || "pending"})`;
}

/** A concrete URL for a template (templates are stored without their leading slash; byUndecodableSegment counts from it). */
const fill = (template: string, value: string) => `${template.startsWith("/") ? "" : "/"}${template.replace(/:[A-Za-z_]+/g, value)}`;

describe("F3 route-stack dump", () => {
  it("writes the dump", async () => {
    // ---- 1. imports
    const dyn = PortedRoutesModule.register(input);
    const imports = (dyn.imports ?? []).map((m) => {
      const d = m as { module?: { name: string } } & { name?: string };
      return d.module?.name ?? d.name ?? "?";
    });

    // ---- 2 and 3: configure() against a recording consumer and gateway
    const gateway: Array<{ index: number; templates: Array<{ template: string; raw: unknown; decodable: unknown }>; chain: number }> = [];
    const consumer: Array<{ index: number; chains: Array<{ id: number; stack: unknown }>; routes: Array<{ path: string; method: string }> }> = [];
    const RM = ["GET", "POST", "PUT", "DELETE", "PATCH", "ALL", "OPTIONS", "HEAD", "SEARCH"];
    let n = 0;
    const fakeGateway = {
      use: (step: AnyFn) => {
        const tag = step.f3 as { chain: NodeMw; templates: string[] } | undefined;
        if (!tag) throw new Error("a gateway step not built by undecodableParamOf");
        gateway.push({
          index: n++,
          chain: idOf(tag.chain),
          templates: tag.templates.map((t) => ({ template: t, raw: probe(tag.chain, fill(t, "%E0%A4%A")), decodable: probe(tag.chain, fill(t, "ok")) })),
        });
      },
    };
    const recordingConsumer = {
      apply: (...mws: NodeMw[]) => ({
        forRoutes: (...routes: Array<{ path: string; method: number }>) => {
          consumer.push({
            index: n++,
            chains: mws.map((mw) => ({ id: idOf(mw), stack: probe(mw, fill(routes[0]?.path ?? "/", "ok")) })),
            routes: routes.map((r) => ({ path: r.path, method: RM[r.method] ?? String(r.method) })),
          });
          return recordingConsumer;
        },
      }),
    };
    const mod = new (PortedRoutesModule as unknown as new (i: PortedRoutesInput, h: unknown) => { configure: (c: unknown) => void })(input, {
      httpAdapter: { getInstance: () => fakeGateway },
    });
    mod.configure(recordingConsumer);

    // ---- 4. the real gateway's router stack
    const legacy = express();
    legacy.use((_req, res) => res.status(299).json({ fellThrough: true }));
    const errorHandler: LegacyErrorHandler = (err, _req, _res, next) => next(err);
    registerHandover(legacy, { modules: [PortedRoutesModule.register(input)], errorHandler });
    const app = await createGateway(legacy, { logger: false });
    const inst = app.getHttpAdapter().getInstance() as { router?: { stack: unknown[] }; _router?: { stack: unknown[] } };
    const layers = (inst.router ?? inst._router)!.stack as Array<{
      name: string;
      handle?: AnyFn;
      route?: { path: string; methods: Record<string, boolean>; stack: Array<{ name: string }> };
    }>;
    const stack = layers.map((l) => {
      if (l.route) return { name: l.name, path: l.route.path, methods: Object.keys(l.route.methods).sort(), handlers: l.route.stack.map((s) => s.name) };
      const tag = l.handle?.f3 as { chain: unknown; templates: string[] } | undefined;
      return tag ? { name: l.name, undecodableParamOf: { chain: idOf(tag.chain), templates: tag.templates } } : { name: l.name };
    });
    await app.close();

    const dump = { imports, gateway, consumer, chainInstances: chainIds.size, stack };
    const out = process.env.F3_DUMP_OUT;
    if (!out) throw new Error("set F3_DUMP_OUT");
    fs.writeFileSync(out, JSON.stringify(dump, null, 2) + "\n", "utf8");
    expect(consumer.length).toBeGreaterThan(0);
  }, 120_000);
});
