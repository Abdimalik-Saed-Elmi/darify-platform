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
 * Nothing here reaches a database: every answer is made before the first read.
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
  let passing: Served;
  beforeAll(async () => {
    // A chain every guard of the mount lets through: authenticate makes an ADMIN (a GLOBAL_ADMIN on the global mount), so the request reaches
    // the handler (which meets this file's database stub and ends in the error path). A chain run twice shows here.
    passing = await serve((order) => ({
      front: [(_req, _res, next) => { order.push("front"); next(); }],
      authenticate: (req, _res, next) => {
        order.push(`authenticate ${req.method} ${req.originalUrl}`);
        (req as unknown as { user: object }).user = req.originalUrl.startsWith("/api/v1/global/") ? { id: "u-2", role: "GLOBAL_ADMIN" } : { id: "u-1", role: "ADMIN", companyId: "c-1" };
        next();
      },
    }));
    given = await serve((order) => ({
      front: [(_req, _res, next) => { order.push("front"); next(); }],
      authenticate: (req, res) => { order.push(`authenticate ${req.method} ${req.originalUrl}`); res.status(418).json({ harnessAuthenticate: true }); },
    }));
    real = await serve(() => ({ front: [] }));
  });
  afterAll(async () => {
    await given?.close();
    await real?.close();
    await passing?.close();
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

  it("leaves a path NestJS does not serve to the legacy app, its chain not run", async () => {
    for (const [method, path] of [["GET", "/api/v1/admin/units/u-1/no-such-list"], ["POST", "/api/v1/admin/facilities/f-1"], ["PATCH", "/api/v1/manager/facilities/f-1"], ["GET", "/api/v1/admin/facilities/f-1/units"]]) {
      const before = given.order.length;
      const res = await fetch(`${given.base}${path}`, { method });
      expect(res.status, `${method} ${path}`).toBe(299);
      expect(given.order.length, `${method} ${path}`).toBe(before);
    }
  });

  /*
   * #104: every facility route of both mounts, behind its mount's chain EXACTLY ONCE (one rate limiter count).
   * HEAD is the trap both ways: Express answers HEAD from a GET route, so HEAD must meet the guards; and Nest
   * runs a GET-bound middleware for HEAD too, so a HEAD binding beside it would run the chain twice on a HEAD
   * that passes it (the recording's rate-limit counter caught exactly that).
   */
  it("#104: GET, HEAD, PUT and DELETE on /facilities and /facilities/:facilityId run the chain once, on both mounts", async () => {
    for (const mount of ["admin", "manager"]) {
      for (const [method, path] of [["GET", `/api/v1/${mount}/facilities`], ["HEAD", `/api/v1/${mount}/facilities`], ["GET", `/api/v1/${mount}/facilities/f-1`], ["HEAD", `/api/v1/${mount}/facilities/f-1`], ["PUT", `/api/v1/${mount}/facilities/f-1`], ["DELETE", `/api/v1/${mount}/facilities/f-1`]]) {
        const before = given.order.length;
        const res = await fetch(`${given.base}${path}`, { method });
        expect(res.status, `${method} ${path}`).toBe(418);
        expect(given.order.slice(before), `${method} ${path}`).toEqual(["front", `authenticate ${method} ${path}`]);
      }
    }
  });

  it("#104: a request the guards let through runs the chain once too - HEAD included", async () => {
    for (const [method, path] of [["GET", "/api/v1/admin/facilities"], ["HEAD", "/api/v1/admin/facilities"], ["GET", "/api/v1/admin/facilities/f-1"], ["HEAD", "/api/v1/admin/facilities/f-1"]]) {
      const before = passing.order.length;
      await fetch(`${passing.base}${path}`, { method });
      expect(passing.order.slice(before), `${method} ${path}`).toEqual(["front", `authenticate ${method} ${path}`]);
    }
  });

  /*
   * GET /pos/products/categories also matches GET /pos/products/:productId, bound by a later binder. A request the guards
   * let through meets both bindings, so the later one leaves that path out - for HEAD as well as GET, because Nest runs a
   * GET-bound middleware for HEAD but matches an exclusion against the request's own method.
   */
  it("GET and HEAD on /pos/products/categories run the admin chain once, though /pos/products/:productId matches it too", async () => {
    for (const method of ["GET", "HEAD"]) {
      const path = "/api/v1/admin/pos/products/categories";
      const before = passing.order.length;
      await fetch(`${passing.base}${path}`, { method });
      expect(passing.order.slice(before), `${method} ${path}`).toEqual(["front", `authenticate ${method} ${path}`]);
    }
  });

  /* ADR-060: GET /global/audit-logs/stats also matches GET /global/audit-logs/:id, of the same binder (audit-log.ts). */
  it("GET and HEAD on /global/audit-logs/stats run the global chain once, though /global/audit-logs/:id matches it too", async () => {
    for (const method of ["GET", "HEAD"]) {
      const path = "/api/v1/global/audit-logs/stats";
      const before = passing.order.length;
      await fetch(`${passing.base}${path}`, { method });
      expect(passing.order.slice(before), `${method} ${path}`).toEqual(["front", `authenticate ${method} ${path}`]);
    }
  });

  /* ADR-060: both paths also match their router's /:id, of the same binding (utility.ts). */
  it("GET and HEAD on /utility-companies/assignable-users and /bulk-utility-bills/context run the admin chain once", async () => {
    for (const path of ["/api/v1/admin/utility-companies/assignable-users", "/api/v1/admin/bulk-utility-bills/context"]) {
      for (const method of ["GET", "HEAD"]) {
        const before = passing.order.length;
        await fetch(`${passing.base}${path}`, { method });
        expect(passing.order.slice(before), `${method} ${path}`).toEqual(["front", `authenticate ${method} ${path}`]);
      }
    }
  });

  /* ADR-060: GET /global/payments/export also matches GET /global/payments/:id, of the same binder (company-billing.ts). */
  it("GET and HEAD on /global/payments/export run the global chain once, though /global/payments/:id matches it too", async () => {
    for (const method of ["GET", "HEAD"]) {
      const path = "/api/v1/global/payments/export";
      const before = passing.order.length;
      await fetch(`${passing.base}${path}`, { method });
      expect(passing.order.slice(before), `${method} ${path}`).toEqual(["front", `authenticate ${method} ${path}`]);
    }
  });

  it("PUT and DELETE on /pos/products/categories are /pos/products/:productId and still meet the admin chain", async () => {
    for (const method of ["PUT", "DELETE"]) {
      const path = "/api/v1/admin/pos/products/categories";
      const before = given.order.length;
      const res = await fetch(`${given.base}${path}`, { method });
      expect(res.status, `${method} ${path}`).toBe(418);
      expect(given.order.slice(before), `${method} ${path}`).toEqual(["front", `authenticate ${method} ${path}`]);
    }
  });

  it("#104: a malformed percent-escape where :facilityId stands meets the mount's chain once, before the decode error", async () => {
    for (const mount of ["admin", "manager"]) {
      for (const method of ["GET", "PUT", "DELETE", "POST"]) {
        const path = `/api/v1/${mount}/facilities/%E0%A4%A`;
        const before = given.order.length;
        const res = await fetch(`${given.base}${path}`, { method });
        expect(res.status, `${method} ${path}`).toBe(418);
        expect(given.order.slice(before), `${method} ${path}`).toEqual(["front", `authenticate ${method} ${path}`]);
      }
    }
    const before = passing.order.length;
    const res = await fetch(`${passing.base}/api/v1/admin/facilities/%E0%A4%A`);
    expect(res.status).not.toBe(200);
    expect(passing.order.slice(before)).toEqual(["front", "authenticate GET /api/v1/admin/facilities/%E0%A4%A"]);
  });

  it("#104: given none, HEAD on a ported read answers the real authenticate's 401, never the handler", async () => {
    for (const path of ["/api/v1/admin/facilities", "/api/v1/manager/facilities/f-1"]) {
      const res = await fetch(`${real.base}${path}`, { method: "HEAD" });
      expect(res.status, path).toBe(401);
    }
  });

  it("given none, runs the real authenticate: no token answers 401 NO_TOKEN", async () => {
    const res = await fetch(`${real.base}/api/v1/admin/facilities`, { method: "POST" });
    expect(res.status).toBe(401);
    expect((await res.json()) as { code?: string }).toMatchObject({ code: "NO_TOKEN" });
  });
});
