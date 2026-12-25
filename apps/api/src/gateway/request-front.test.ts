import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type express from "express";

/**
 * ONE REQUEST FRONT FOR ALL (src/platform/request-front.ts): the gateway's last step (src/platform/last-step.ts) and every
 * chain NestJS runs in front of its routes hold the IDENTICAL function objects in the same order. A second instance would
 * answer the same and still be wrong: a second rate limiter keeps a count of its own, so a caller would get the limit twice.
 *
 * The chains are read from the inside: `authenticate` is replaced by a guard that answers with the stack of the Express
 * app it runs in (`req.app`), the chain's own. The last step's stack is read from the handover.
 */
type Handle = (...args: unknown[]) => unknown;
/** An Express 4 app, as far as its stack is read here. */
type Stacked = { _router: { stack: { handle: unknown; route?: { path: string } }[] }; get(name: string): unknown };
const seen = vi.hoisted(() => {
  process.env.JWT_SECRET_KEY ||= "request-front-test-secret-at-least-32-chars";
  return { fronts: [] as unknown[], chained: [] as unknown[], stack: [] as unknown[] };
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
    const app = req.app as unknown as Stacked;
    seen.stack = app._router.stack.map((layer) => layer.handle);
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

/** The layers of the gateway's last step, after the same two. */
function lastStep() {
  const app = handoverOf(legacy)!.lastStep as unknown as Stacked;
  expect(app.get("trust proxy")).toBe(1);
  const layers = app._router.stack.slice(2);
  return { handles: layers.map((l) => l.handle) as Handle[], routes: layers.map((l) => l.route?.path) };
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

  it("is the first thing in the last step and in the chain of each mount, the same objects in the same order", async () => {
    const front = seen.fronts[0] as Handle[];
    const { handles: last, routes } = lastStep();
    front.forEach((mw, i) => expect(last[i], `the last step, ${i}`).toBe(mw));
    // After it, four and no more: /health, the upload error handler, the 404 and the error handler.
    const [, uploadErrors, notFound, errorHandler, ...more] = last.slice(front.length);
    expect(routes.slice(front.length)).toEqual(["/health", undefined, undefined, undefined]);
    expect(uploadErrors).toBe(fileUploadErrorHandler);
    const answered: unknown[] = [];
    const res = { status: (code: number) => (answered.push(code), res), json: (body: unknown) => void answered.push(body) };
    notFound({ headers: {}, originalUrl: "/asked" }, res);
    expect(answered).toEqual([404, { error: "Route not found", path: "/asked" }]);
    expect(errorHandler).toBe(handoverOf(legacy)!.errorHandler);
    expect(more).toEqual([]);

    for (const path of ["admin/buildings", "admin/financial/invoices", "admin/sales/listings", "manager/buildings", "global/company/get", "tenant/invoices", "property-owner/units", "utility/bills", "auth/profile"]) {
      const chain = await stackOf(`/api/v1/${path}`);
      expect(chain, path).not.toEqual(last);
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
