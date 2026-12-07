import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import http from "http";
import type { AddressInfo } from "net";

/**
 * ISSUE #134: THE COMPOSITION ROOT TAKES ITS AUTHENTICATION STEP AS AN INPUT, AND DEFAULTS TO THE REAL ONE.
 *
 * The read harness (scripts/postgres-boot/serve-aggregate.ts) authenticates by header, as every harness
 * lane does for the Express routers it mounts. To serve a route NestJS took over THROUGH THIS SAME
 * composition root, it passes that step in as `authenticate`. Proved both ways on a ported route
 * (POST /api/v1/admin/facilities and its manager twin):
 *   - given an `authenticate`, that step runs at the head of each mount's guards, after `front`;
 *   - given none, the REAL authenticate runs: a request with no token answers its 401 NO_TOKEN.
 * Nothing here reaches a database: both answers are made before the first read.
 */
vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "ported-routes-test-secret-at-least-32-characters";
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => { throw new Error(`ported-routes.test: no database (read of prisma.${String(p)})`); } }),
}));

import express from "express";
import { createGateway } from "@/gateway/create-gateway";
import { registerHandover, type LegacyErrorHandler } from "@/gateway/handover";
import { PortedRoutesModule, type PortedRoutesInput } from "./ported-routes";

type Served = { base: string; close: () => Promise<void>; order: string[] };

async function serve(input: (order: string[]) => PortedRoutesInput): Promise<Served> {
  const order: string[] = [];
  const legacy = express();
  legacy.use((_req, res) => res.status(299).json({ fellThrough: true }));
  const errorHandler: LegacyErrorHandler = (err, _req, _res, next) => next(err);
  registerHandover(legacy, { modules: [PortedRoutesModule.register(input(order))], errorHandler });
  const gateway = await createGateway(legacy, { logger: false });
  const server = http.createServer(gateway.getHttpAdapter().getInstance());
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    order,
    close: async () => {
      await new Promise<void>((r) => server.close(() => r()));
      await gateway.close();
    },
  };
}

describe("PortedRoutesModule's authenticate input (#134)", () => {
  let given: Served;
  let real: Served;
  beforeAll(async () => {
    given = await serve((order) => ({
      front: [(_req, _res, next) => { order.push("front"); next(); }],
      authenticate: (req, res) => { order.push(`authenticate ${req.method} ${req.originalUrl}`); res.status(418).json({ harnessAuthenticate: true }); },
    }));
    real = await serve(() => ({ front: [] }));
  });
  afterAll(async () => {
    await given?.close();
    await real?.close();
  });

  it("runs the given step at the head of the admin mount's guards, after front", async () => {
    const res = await fetch(`${given.base}/api/v1/admin/facilities`, { method: "POST" });
    expect(res.status).toBe(418);
    expect(await res.json()).toEqual({ harnessAuthenticate: true });
    expect(given.order.slice(-2)).toEqual(["front", "authenticate POST /api/v1/admin/facilities"]);
  });

  it("runs it on the manager mount too", async () => {
    const res = await fetch(`${given.base}/api/v1/manager/facilities`, { method: "POST" });
    expect(res.status).toBe(418);
    expect(given.order.at(-1)).toBe("authenticate POST /api/v1/manager/facilities");
  });

  it("leaves a path NestJS does not serve to the legacy app", async () => {
    const before = given.order.length;
    const res = await fetch(`${given.base}/api/v1/admin/facilities`, { method: "GET" });
    expect(res.status).toBe(299);
    expect(given.order.length).toBe(before);
  });

  it("given none, runs the real authenticate: no token answers 401 NO_TOKEN", async () => {
    const res = await fetch(`${real.base}/api/v1/admin/facilities`, { method: "POST" });
    expect(res.status).toBe(401);
    expect((await res.json()) as { code?: string }).toMatchObject({ code: "NO_TOKEN" });
  });
});
