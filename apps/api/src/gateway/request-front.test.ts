import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type express from "express";

/**
 * ONE REQUEST FRONT FOR BOTH (src/platform/request-front.ts): the Express app and every chain NestJS runs in front of its
 * routes hold the IDENTICAL function objects in the same order. A second instance would answer the same and still be
 * wrong: a second rate limiter keeps a count of its own, so a caller would get the limit twice.
 *
 * The stacks are read from the inside: `authenticate` is replaced by a guard that answers with the stack of the Express
 * app it runs in (`req.app`), which is the legacy app for /settings and the chain's own app for a route NestJS serves.
 */
type Handle = (...args: unknown[]) => unknown;
const seen = vi.hoisted(() => {
  process.env.JWT_SECRET_KEY ||= "request-front-test-secret-at-least-32-chars";
  return { fronts: [] as unknown[], chained: [] as unknown[], stack: [] as unknown[], routes: [] as unknown[] };
});

vi.mock("@/lib/prisma", () => ({ default: {} }));
vi.mock("@/platform/request-front", async (original) => {
  const real = await original<typeof import("@/platform/request-front")>();
  const createRequestFront: typeof real.createRequestFront = () => {
    const made = real.createRequestFront();
    seen.fronts.push(made.front);
    return made;
  };
  return { ...real, createRequestFront };
});
vi.mock("@/routes/nest/binders/chain", async (original) => {
  const real = await original<typeof import("@/routes/nest/binders/chain")>();
  const legacyChain: typeof real.legacyChain = (front, guards) => {
    seen.chained.push(front);
    return real.legacyChain(front, guards);
  };
  return { ...real, legacyChain };
});
vi.mock("@/middlewares/auth", async (original) => ({
  ...(await original<typeof import("@/middlewares/auth")>()),
  authenticate: (req: express.Request, res: express.Response) => {
    const app = req.app as unknown as { _router: { stack: { handle: unknown; route?: { path: string } }[] }; get(name: string): unknown };
    seen.stack = app._router.stack.map((layer) => layer.handle);
    seen.routes = app._router.stack.map((layer) => layer.route?.path);
    res.status(401).json({ trustProxy: app.get("trust proxy") });
  },
}));

import { handoverOf } from "@/gateway/handover";
import fileUploadErrorHandler from "@/middlewares/fileUploadErrorHandler";
import { send, startArms, type Arms } from "@/test-support/gateway-arms";

let arms: Arms;
let legacy: object;
beforeAll(async () => {
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { createGateway } = await import("@/gateway/create-gateway");
  const { app } = createLegacyExpressApp();
  legacy = app;
  arms = await startArms(() => app as never, (legacy) => createGateway(legacy, { logger: false }));
}, 180_000);
afterAll(() => arms?.close());

/** The handlers of the app that answered `path`, after the two every Express 4 app starts with (query, expressInit). */
async function stackOf(path: string): Promise<Handle[]> {
  seen.stack = [];
  const answer = await send(arms.after, { method: "GET", path, headers: {} });
  expect([answer.status, JSON.parse(answer.body.toString("utf8"))], path).toEqual([401, { trustProxy: 1 }]);
  return seen.stack.slice(2) as Handle[];
}

describe("the request front", () => {
  it("is built once for the app, in this order", () => {
    expect(seen.fronts).toHaveLength(1);
    expect((seen.fronts[0] as Handle[]).map((mw) => mw.name || "(the general rate limiter)")).toEqual([
      "helmetMiddleware",
      "corsMiddleware",
      "logger",
      "(the general rate limiter)",
      "jsonParser",
      "urlencodedParser",
      "cookieParser",
      "sanitizeAll",
      "apiLogger",
    ]);
  });

  it("is the first thing in the Express app and in the chain of each mount, the same objects in the same order", async () => {
    const front = seen.fronts[0] as Handle[];
    const settings = await stackOf("/api/v1/settings/no-such-address"); // Express: the last router it mounts
    front.forEach((mw, i) => expect(settings[i], `the Express app, ${i}`).toBe(mw));
    // After it, five and no more: /health, the upload error handler, the settings router, the 404 and the error handler.
    const { default: settingsRoutes } = await import("@/routes/settings/settings.Routes");
    const [, uploadErrors, settingsRouter, notFound, errorHandler, ...more] = settings.slice(front.length);
    expect(seen.routes.slice(2 + front.length)).toEqual(["/health", undefined, undefined, undefined, undefined]);
    expect(uploadErrors).toBe(fileUploadErrorHandler);
    expect(settingsRouter).toBe(settingsRoutes);
    const answered: unknown[] = [];
    const res = { status: (code: number) => (answered.push(code), res), json: (body: unknown) => void answered.push(body) };
    notFound({ headers: {}, originalUrl: "/asked" }, res);
    expect(answered).toEqual([404, { error: "Route not found", path: "/asked" }]);
    expect(errorHandler).toBe(handoverOf(legacy)!.errorHandler);
    expect(more).toEqual([]);

    for (const path of ["admin/buildings", "admin/financial/invoices", "admin/sales/listings", "manager/buildings", "global/company/get", "tenant/invoices", "property-owner/units", "utility/bills", "auth/profile"]) {
      const chain = await stackOf(`/api/v1/${path}`);
      expect(chain, path).not.toEqual(settings);
      front.forEach((mw, i) => expect(chain[i], `${path}, ${i}`).toBe(mw));
      expect(chain[front.length], path).toBe(fileUploadErrorHandler);
      for (const guard of chain.slice(front.length)) expect(front, path).not.toContain(guard);
    }
  });

  it("is what every chain of every binder was given, whether or not a request above reached it", () => {
    expect(seen.chained.length).toBeGreaterThan(50);
    for (const front of seen.chained) expect(front).toBe(seen.fronts[0]);
  });
});
