import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import net from "net";
import type express from "express";
import jwt from "jsonwebtoken";

/**
 * P2-03: THE NESTJS GATEWAY CHANGES NOTHING FOR A REQUEST IT DOES NOT ROUTE - AND TODAY IT ROUTES NONE.
 *
 * Every scenario is sent to two servers built from the SAME factory (src/legacy-express-app.ts):
 * BEFORE serves the legacy app as `http.createServer(app)` - src/index.ts before P2-03 - and AFTER
 * serves it through createGateway() - src/index.ts now. The two raw answers must be identical: status,
 * status message, every raw header in wire order (only `Date` masked), and the body byte for byte.
 *
 * The legacy app's whole middleware chain is the real one: helmet, CORS (whitelist and its error), the
 * rate limiter, morgan, the 50 MB JSON parser with the WaafiPay raw-body capture, the 50 MB urlencoded
 * parser, cookie-parser, sanitizeAll, apiLogger, fileUploadErrorHandler, the routers with their own
 * authenticate / requireWritableCompany / authorize, multer, the 404 handler and the error handler.
 *
 * What is harness, declared:
 *   - the database is the in-memory client (src/test-support/fake-prisma.ts), fresh and identically
 *     seeded before EACH arm's request, so both arms start every request from the same state;
 *   - `authenticate` lets a request carrying `x-test-user` through as that user (the characterisation
 *     suites' stub); a request WITHOUT it runs the REAL authenticate - which is how the 401s below are
 *     the real ones;
 *   - the WaafiPay callback controller is replaced by one that runs the REAL signature check
 *     (verifyWaafiPayWebhookSignature, which reads `req.rawBody`) with a test secret and reports what
 *     it saw; the real controller would first look the secret up per company, which is not the claim;
 *   - the storage upload (`uploadFile`) records the bytes it was handed instead of calling Spaces: the
 *     bytes it was handed ARE the stored file;
 *   - the read, the write and the upload that fall through are THIS FILE'S OWN ROUTES (harnessRoutes, below), put on the
 *     legacy app of both arms just before its 404 handler, behind the real authenticate, requireWritableCompany and
 *     authorize. NestJS has never heard of them, so they reach Express only if the gateway hands them over, and no route
 *     of the product has to stay on Express for this file to prove it (ADR-060);
 *   - the guards of the admin mount (adminGuards, below) stand on the legacy app of both arms, in front of /api/v1/admin and
 *     just before its 404 handler. The product's own are in front of the routes NestJS serves (src/routes/nest), and the
 *     Express router that held them is gone: with them here, BEFORE still says what those guards answer, and what NestJS
 *     answers on /api/v1/admin/buildings is held to it, byte for byte;
 *   - Date is frozen and process.uptime() is constant, so /health answers the same twice.
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "gateway-fall-through-test-secret-at-least-32-chars";
  return {
    db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
    stored: [] as Array<{ sha256: string; size: number; originalname: string; mimetype: string }>,
    webhookSecret: "whsec-gateway-fall-through-test",
  };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/middlewares/auth", async (importActual) => {
  const actual = await importActual<typeof import("@/middlewares/auth")>();
  return {
    ...actual,
    authenticate: (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const raw = req.header("x-test-user");
      if (!raw) return actual.authenticate(req as never, res, next);
      (req as unknown as { user: unknown }).user = JSON.parse(raw);
      next();
    },
  };
});
vi.mock("@/controller/public/WaafiPayWebhookController", async () => {
  const { verifyWaafiPayWebhookSignature } = await import("@/services/waafipay-webhook.service");
  const waafiPayCallbackWebhook = (req: express.Request, res: express.Response) => {
    const raw = req.rawBody;
    res.status(200).json({
      signature: verifyWaafiPayWebhookSignature(req, h.webhookSecret),
      rawBodyIsBuffer: Buffer.isBuffer(raw),
      rawBodySha256: Buffer.isBuffer(raw) ? crypto.createHash("sha256").update(raw).digest("hex") : null,
      rawBodyLength: Buffer.isBuffer(raw) ? raw.length : null,
      parsedEvent: (req.body as { event?: unknown })?.event ?? null,
    });
  };
  return { waafiPayCallbackWebhook };
});
vi.mock("@/lib/digitalocean-spaces", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/digitalocean-spaces")>();
  return {
    ...actual,
    uploadFile: async (file: Express.Multer.File) => {
      h.stored.push({ sha256: crypto.createHash("sha256").update(file.buffer).digest("hex"), size: file.buffer.length, originalname: file.originalname, mimetype: file.mimetype });
      return { success: true, document: { fileUrl: `https://storage.example.invalid/${file.originalname}` } };
    },
  };
});
// As the characterisation suites: no headless browser, no child process.
vi.mock("whatsapp-web.js", () => {
  class Client {
    on() {
      return this;
    }
    async initialize() {
      throw new Error("no browser in the gateway test");
    }
    async destroy() {}
    async logout() {}
  }
  class LocalAuth {}
  class MessageMedia {}
  return { Client, LocalAuth, MessageMedia, default: { Client, LocalAuth, MessageMedia } };
});
vi.mock("child_process", async (importActual) => {
  const actual = await importActual<typeof import("child_process")>();
  const execSync = () => Buffer.alloc(0);
  return { ...actual, execSync, default: { ...actual, execSync } };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { comparable, send, startArms, type Arms, type RawAnswer, type RawRequest } from "@/test-support/gateway-arms";
import { handoverOf, registerHandover } from "./handover";
import { movedAsStackRoutes } from "./moved-routes";

const C = "665f0000000000000000c001";
const BUILDING = "665f0000000000000000b001";
const UNIT = "665f0000000000000000b002";
const DEAL = "665f0000000000000000d001";
const ADMIN = { id: "665f0000000000000000a001", email: "a@x.test", name: "Ayan", role: "ADMIN", companyId: C };
const HARNESS = "/api/v1/gateway-fall-through"; // served by harnessRoutes, below, and by nothing else
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally

function fresh() {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("user", { ...ADMIN, isDeleted: false, isActive: true });
  h.db.seed("building", { id: BUILDING, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  h.db.seed("unit", { id: UNIT, companyId: C, buildingId: BUILDING, unitNumber: "12A", floorNumber: 1, isDeleted: false });
  h.db.seed("deal", { id: DEAL, companyId: C, unitId: UNIT, listingId: "665f0000000000000000d002", buyerPersonId: "665f0000000000000000d003", state: "RESERVATION", depositMinor: 500_000, offerPriceMinor: 12_000_000 });
}

/** The three routes that fall through: a read, a write and an upload, behind the guards and the multer the product uses. */
async function harnessRoutes(): Promise<express.Router> {
  const { Router } = await import("express");
  const { authenticate, authorize } = await import("@/middlewares/auth");
  const { requireWritableCompany } = await import("@/middlewares/company-access");
  const { singleFileUpload } = await import("@/middlewares/uploadMiddleware");
  const { uploadFile } = await import("@/lib/digitalocean-spaces");
  const router = Router();
  router.use(authenticate as express.RequestHandler, requireWritableCompany as express.RequestHandler, authorize("ADMIN") as express.RequestHandler);
  const caller = (req: express.Request) => (req as unknown as { user: { id: string; companyId: string } }).user;
  router.get("/who", async (req, res) => {
    const user = await h.db.asGlobalClient.user.findFirst({ where: { id: caller(req).id } });
    res.json({ authenticated: true, userId: user?.id, role: user?.role });
  });
  router.post("/deals/:dealId/start-closing", async (req, res) => {
    const { companyId } = caller(req);
    const deal = await h.db.asGlobalClient.deal.findFirst({ where: { id: req.params.dealId, companyId } });
    const moved = await h.db.asGlobalClient.deal.update({ where: { id: req.params.dealId }, data: { state: "CLOSING" } });
    await h.db.asGlobalClient.dealEvent.create({ data: { companyId, dealId: req.params.dealId, kind: "TRANSITION", fromState: deal!.state, toState: moved.state, note: req.body.note, occurredAt: new Date(), byUserId: caller(req).id } });
    res.json({ success: true, data: { id: moved.id, state: moved.state } });
  });
  router.post("/upload", singleFileUpload as express.RequestHandler, async (req, res) => {
    const stored = await uploadFile(req.file!, caller(req).companyId, "OTHER");
    res.status(201).json({ success: true, data: { kind: req.body.kind, url: stored.document?.fileUrl } });
  });
  return router;
}

/** The admin mount's guards, the real ones in the product's order (src/routes/nest/ported-routes.ts, adminChain), and no route. */
async function adminGuards(): Promise<express.RequestHandler[]> {
  const { authenticate, authorize } = await import("@/middlewares/auth");
  const { requireWritableCompany } = await import("@/middlewares/company-access");
  return [authenticate, requireWritableCompany, authorize("ADMIN")] as express.RequestHandler[];
}

/**
 * The legacy app as it ships, with this file's guards and routes behind its whole middleware and just before its 404 handler,
 * and handed over without the last step that ships in front of it (src/platform/last-step.ts; last-step.test.ts holds that one).
 */
function withHarnessRoutes(app: express.Express, harness: express.Router): express.Express {
  registerHandover(app, { ...handoverOf(app)!, lastStep: undefined });
  app.use(harness);
  const { stack } = (app as unknown as { _router: { stack: Array<{ regexp: { fast_star?: boolean } }> } })._router;
  const [mounted] = stack.splice(-1);
  const notFound = stack.findIndex((layer) => layer.regexp.fast_star); // app.use("*")
  if (notFound < 0) throw new Error("the legacy app has no 404 handler to stand before");
  stack.splice(notFound, 0, mounted);
  return app;
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T09:00:00.000Z") });
  vi.spyOn(process, "uptime").mockReturnValue(42);
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    const opts = (typeof first === "object" && first ? first : {}) as { host?: string; path?: string };
    const host = opts.host ?? (typeof args[1] === "string" ? (args[1] as string) : undefined);
    const loopback = !!opts.path || (!!host && ["127.0.0.1", "localhost", "::1"].includes(host));
    if (!loopback) {
      process.nextTick(() => this.destroy(new Error(`network refused in the gateway test: ${host ?? "unknown"}`)));
      return this;
    }
    return (realConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;
  (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { createGateway } = await import("@/gateway/create-gateway");
  const harness = (await import("express")).Router();
  harness.use("/api/v1/admin", ...(await adminGuards()));
  harness.use(HARNESS, await harnessRoutes());
  arms = await startArms(() => withHarnessRoutes(createLegacyExpressApp().app, harness) as never, (legacy) => createGateway(legacy, { logger: false }));
}, 180_000);

afterAll(async () => {
  await arms?.close();
  net.Socket.prototype.connect = realConnect;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The same request to BEFORE and AFTER, each from a freshly seeded database; the two answers. */
async function both(r: RawRequest): Promise<{ before: RawAnswer; after: RawAnswer }> {
  fresh();
  const before = await send(arms.before, r);
  fresh();
  const after = await send(arms.after, r);
  return { before, after };
}

async function identical(r: RawRequest): Promise<RawAnswer> {
  const { before, after } = await both(r);
  expect(comparable(after)).toEqual(comparable(before));
  return after;
}

const json = (a: RawAnswer) => JSON.parse(a.body.toString("utf8"));
const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");

function signed(body: Buffer, secret = h.webhookSecret) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const eventId = "evt-gateway-1";
  const signature = crypto.createHmac("sha256", secret).update(`${timestamp}.${eventId}.${body}`).digest("hex");
  return {
    "content-type": "application/json",
    "content-length": body.length,
    "x-webhook-timestamp": timestamp,
    "x-webhook-event-id": eventId,
    "x-webhook-signature": signature,
  };
}

describe("P2-03 gateway shell: every fall-through answer is the legacy app's own, byte for byte", () => {
  it("the gateway registers only the routes the legacy app handed over (#103, #104, #105, #106, #107, #108, #109, #110, #153): every facility, unit-type and unit route on both mounts, the Persons search, record and read, PATCH toggle-status, PUT and DELETE /buildings/:id and the two picture uploads on their three registrations, POST /buildings on both mounts, the ten no-money business-door routes, the company overrides and the bill on the global mount, nothing else", () => {
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = new Set(stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`));
    // Each path appears as its legacy-chain middleware layer and its controller layer; the set holds each once.
    expect([...routes].sort()).toEqual([
      "delete /api/v1/admin/branches/:branchId",
      "delete /api/v1/admin/buildings/:buildingId",
      "delete /api/v1/admin/facilities/:facilityId",
      "delete /api/v1/manager/buildings/:buildingId",
      "delete /api/v1/manager/facilities/:facilityId",
      "get /api/v1/admin/facilities",
      "get /api/v1/admin/facilities/:facilityId",
      "get /api/v1/admin/persons",
      "get /api/v1/admin/persons/:personId",
      "get /api/v1/manager/facilities",
      "get /api/v1/manager/facilities/:facilityId",
      "patch /api/v1/admin/branches/:branchId/toggle-status",
      "patch /api/v1/admin/buildings/:buildingId/toggle-status",
      "patch /api/v1/manager/buildings/:buildingId/toggle-status",
      "post /api/v1/admin/branches/upload/:buildingId/gallery",
      "post /api/v1/admin/branches/upload/:buildingId/image",
      "post /api/v1/admin/buildings/upload/:buildingId/gallery",
      "post /api/v1/admin/buildings/upload/:buildingId/image",
      "post /api/v1/admin/facilities",
      "post /api/v1/admin/facilities/bulk",
      "post /api/v1/admin/persons",
      "post /api/v1/manager/buildings/upload/:buildingId/gallery",
      "post /api/v1/manager/buildings/upload/:buildingId/image",
      "post /api/v1/manager/facilities",
      "post /api/v1/manager/facilities/bulk",
      "put /api/v1/admin/branches/:branchId",
      "put /api/v1/admin/buildings/:buildingId",
      "put /api/v1/admin/facilities/:facilityId",
      "put /api/v1/manager/buildings/:buildingId",
      "put /api/v1/manager/facilities/:facilityId",
      // #105
      "delete /api/v1/admin/unit-types/:unitTypeId",
      "delete /api/v1/manager/unit-types/:unitTypeId",
      "get /api/v1/admin/unit-types",
      "get /api/v1/admin/unit-types/:unitTypeId",
      "get /api/v1/manager/unit-types",
      "get /api/v1/manager/unit-types/:unitTypeId",
      "post /api/v1/admin/unit-types",
      "post /api/v1/admin/unit-types/bulk",
      "post /api/v1/manager/unit-types",
      "post /api/v1/manager/unit-types/bulk",
      "put /api/v1/admin/unit-types/:unitTypeId",
      "put /api/v1/manager/unit-types/:unitTypeId",
      // #108: every unit route of the three building-unit registrations and of /units on both mounts
      "get /api/v1/admin/buildings/:buildingId/units",
      "post /api/v1/admin/buildings/:buildingId/units",
      "post /api/v1/admin/buildings/:buildingId/units/bulk",
      "get /api/v1/admin/buildings/:buildingId/units/:unitId",
      "put /api/v1/admin/buildings/:buildingId/units/:unitId",
      "delete /api/v1/admin/buildings/:buildingId/units/:unitId",
      "get /api/v1/admin/branches/:branchId/units",
      "post /api/v1/admin/branches/:branchId/units",
      "post /api/v1/admin/branches/:branchId/units/bulk",
      "get /api/v1/admin/branches/:branchId/units/:unitId",
      "put /api/v1/admin/branches/:branchId/units/:unitId",
      "delete /api/v1/admin/branches/:branchId/units/:unitId",
      "get /api/v1/manager/buildings/:buildingId/units",
      "post /api/v1/manager/buildings/:buildingId/units",
      "post /api/v1/manager/buildings/:buildingId/units/bulk",
      "get /api/v1/manager/buildings/:buildingId/units/:unitId",
      "put /api/v1/manager/buildings/:buildingId/units/:unitId",
      "delete /api/v1/manager/buildings/:buildingId/units/:unitId",
      "get /api/v1/admin/units",
      "post /api/v1/admin/units/bulk-assign-type",
      "get /api/v1/admin/units/:unitId",
      "post /api/v1/admin/units/upload/:unitId/image",
      "post /api/v1/admin/units/upload/:unitId/gallery",
      "get /api/v1/manager/units",
      "post /api/v1/manager/units/bulk-assign-type",
      "get /api/v1/manager/units/:unitId",
      "post /api/v1/manager/units/upload/:unitId/image",
      "post /api/v1/manager/units/upload/:unitId/gallery",
      // #109: POST /buildings on the admin mount and the manager router's create stub (the /branches twin is retired)
      "post /api/v1/admin/buildings",
      "post /api/v1/manager/buildings",
      // #110: the no-money business doors - the three periods reads, pm's owner change, the association period's
      // amendment, shared parts and committee, the sales period's end, and the building title chain and its evidence
      "get /api/v1/admin/pm/buildings/:buildingId/attachments",
      "post /api/v1/admin/pm/buildings/:buildingId/attachment/owner",
      "get /api/v1/admin/associations/buildings/:buildingId/attachments",
      "patch /api/v1/admin/associations/buildings/:buildingId/attachment",
      "post /api/v1/admin/associations/buildings/:buildingId/attachment/shared-parts",
      "post /api/v1/admin/associations/buildings/:buildingId/attachment/committee",
      "get /api/v1/admin/sales/buildings/:buildingId/attachments",
      "post /api/v1/admin/sales/buildings/:buildingId/attachment/end",
      "post /api/v1/admin/sales/buildings/:buildingId/title-chain",
      "post /api/v1/admin/sales/buildings/:buildingId/title-chain/evidence",
      // #194: sales' title chain and a Unit's inventory items, in the controller's order
      "get /api/v1/admin/sales/title/rules",
      "get /api/v1/admin/sales/title/units/:unitId/chain",
      "post /api/v1/admin/sales/title/units/:unitId/chain",
      "get /api/v1/admin/sales/title/chains/:chainId",
      "patch /api/v1/admin/sales/title/chains/:chainId",
      "post /api/v1/admin/sales/title/chains/:chainId/links",
      "post /api/v1/admin/sales/title/chains/:chainId/evidence",
      "get /api/v1/admin/sales/title/chains/:chainId/completeness",
      "get /api/v1/admin/sales/units/:unitId/inventory-items",
      "post /api/v1/admin/sales/units/:unitId/inventory-item",
      "post /api/v1/admin/sales/units/:unitId/inventory-item/detach",
      // #163: every maintenance-request route of the five registrations - /maintenance-requests on both mounts (with
      // the costs read) and a Building's requests on /admin/buildings, /admin/branches and /manager/buildings
      "get /api/v1/admin/maintenance-requests",
      "post /api/v1/admin/maintenance-requests",
      "get /api/v1/admin/maintenance-requests/:maintenanceId/costs",
      "get /api/v1/admin/maintenance-requests/:maintenanceId",
      "put /api/v1/admin/maintenance-requests/:maintenanceId",
      "delete /api/v1/admin/maintenance-requests/:maintenanceId",
      "get /api/v1/manager/maintenance-requests",
      "post /api/v1/manager/maintenance-requests",
      "get /api/v1/manager/maintenance-requests/:maintenanceId/costs",
      "get /api/v1/manager/maintenance-requests/:maintenanceId",
      "put /api/v1/manager/maintenance-requests/:maintenanceId",
      "delete /api/v1/manager/maintenance-requests/:maintenanceId",
      "get /api/v1/admin/buildings/:buildingId/maintenance-requests",
      "post /api/v1/admin/buildings/:buildingId/maintenance-requests",
      "get /api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId",
      "put /api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId",
      "delete /api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId",
      "get /api/v1/admin/branches/:branchId/maintenance-requests",
      "post /api/v1/admin/branches/:branchId/maintenance-requests",
      "get /api/v1/admin/branches/:branchId/maintenance-requests/:maintenanceId",
      "put /api/v1/admin/branches/:branchId/maintenance-requests/:maintenanceId",
      "delete /api/v1/admin/branches/:branchId/maintenance-requests/:maintenanceId",
      "get /api/v1/manager/buildings/:buildingId/maintenance-requests",
      "post /api/v1/manager/buildings/:buildingId/maintenance-requests",
      "get /api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId",
      "put /api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId",
      "delete /api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId",
      // #189: the reference lists - /units-of-measure and /suppliers on both mounts, and the category routes of
      // /inventory and /pos/products
      "get /api/v1/admin/units-of-measure",
      "post /api/v1/admin/units-of-measure",
      "patch /api/v1/admin/units-of-measure/:unitId",
      "get /api/v1/admin/suppliers",
      "post /api/v1/admin/suppliers",
      "patch /api/v1/admin/suppliers/:supplierId",
      "get /api/v1/admin/inventory/categories",
      "post /api/v1/admin/inventory/categories",
      "get /api/v1/admin/inventory/categories/:categoryId",
      "put /api/v1/admin/inventory/categories/:categoryId",
      "delete /api/v1/admin/inventory/categories/:categoryId",
      "get /api/v1/admin/pos/products/categories",
      "post /api/v1/admin/pos/products/categories",
      "put /api/v1/admin/pos/products/categories/:categoryId",
      "delete /api/v1/admin/pos/products/categories/:categoryId",
      "get /api/v1/manager/units-of-measure",
      "post /api/v1/manager/units-of-measure",
      "patch /api/v1/manager/units-of-measure/:unitId",
      "get /api/v1/manager/suppliers",
      "post /api/v1/manager/suppliers",
      "patch /api/v1/manager/suppliers/:supplierId",
      "get /api/v1/manager/inventory/categories",
      "post /api/v1/manager/inventory/categories",
      "get /api/v1/manager/inventory/categories/:categoryId",
      "put /api/v1/manager/inventory/categories/:categoryId",
      "delete /api/v1/manager/inventory/categories/:categoryId",
      "get /api/v1/manager/pos/products/categories",
      "post /api/v1/manager/pos/products/categories",
      "put /api/v1/manager/pos/products/categories/:categoryId",
      "delete /api/v1/manager/pos/products/categories/:categoryId",
      // #203: pm's tenants and their documents, on both mounts
      "get /api/v1/admin/tenants",
      "post /api/v1/admin/tenants",
      "post /api/v1/admin/tenants/import",
      "post /api/v1/admin/tenants/:tenantId/create-user",
      "get /api/v1/admin/tenants/:tenantId",
      "put /api/v1/admin/tenants/:tenantId",
      "delete /api/v1/admin/tenants/:tenantId",
      "get /api/v1/admin/tenants/:tenantId/documents",
      "post /api/v1/admin/tenants/:tenantId/documents",
      "get /api/v1/manager/tenants",
      "post /api/v1/manager/tenants",
      "post /api/v1/manager/tenants/import",
      "post /api/v1/manager/tenants/:tenantId/create-user",
      "get /api/v1/manager/tenants/:tenantId",
      "put /api/v1/manager/tenants/:tenantId",
      "delete /api/v1/manager/tenants/:tenantId",
      "get /api/v1/manager/tenants/:tenantId/documents",
      "post /api/v1/manager/tenants/:tenantId/documents",
      // #214: HRM's designations and staff (the admin mount's /hrm)
      "get /api/v1/admin/hrm/designations",
      "post /api/v1/admin/hrm/designations",
      "get /api/v1/admin/hrm/designations/:designationId",
      "put /api/v1/admin/hrm/designations/:designationId",
      "delete /api/v1/admin/hrm/designations/:designationId",
      "get /api/v1/admin/hrm/staff",
      "post /api/v1/admin/hrm/staff",
      "get /api/v1/admin/hrm/staff/:employeeId",
      "put /api/v1/admin/hrm/staff/:employeeId",
      "delete /api/v1/admin/hrm/staff/:employeeId",
      // #207 (P3 M05): the ownership writes - POST /units/:unitId/ownerships, PUT and DELETE /ownerships/:ownershipId,
      // PUT /units/:unitId/assignment and /fee-settings, the owner bootstrap and the bulk assignment on both mounts, and
      // the handover on the admin mount
      ...(["admin", "manager"] as const).flatMap((m) => [
        `post /api/v1/${m}/units/:unitId/ownerships`,
        `put /api/v1/${m}/ownerships/:ownershipId`,
        `delete /api/v1/${m}/ownerships/:ownershipId`,
        `put /api/v1/${m}/units/:unitId/assignment`,
        `put /api/v1/${m}/units/:unitId/fee-settings`,
        `post /api/v1/${m}/units/:unitId/owners/bootstrap`,
        `post /api/v1/${m}/owners/:ownerId/ownerships/bulk`,
      ]),
      "post /api/v1/admin/units/:unitId/handover",
      // #221: Company settings A - the e-mail, e-mail template, SMS and WhatsApp settings (the admin mount's /settings)
      "get /api/v1/admin/settings/email",
      "put /api/v1/admin/settings/email",
      "post /api/v1/admin/settings/email/test",
      "get /api/v1/admin/settings/email-templates",
      "post /api/v1/admin/settings/email-templates/preview",
      "post /api/v1/admin/settings/email-templates",
      "get /api/v1/admin/settings/email-templates/:id",
      "put /api/v1/admin/settings/email-templates/:id",
      "post /api/v1/admin/settings/email-templates/:id/activate",
      "post /api/v1/admin/settings/email-templates/:id/restore-default",
      "delete /api/v1/admin/settings/email-templates/:id",
      "get /api/v1/admin/settings/sms",
      "put /api/v1/admin/settings/sms",
      "post /api/v1/admin/settings/sms/test",
      "post /api/v1/admin/settings/sms/send-test",
      "get /api/v1/admin/settings/whatsapp",
      "put /api/v1/admin/settings/whatsapp",
      "post /api/v1/admin/settings/whatsapp/web/connect",
      "post /api/v1/admin/settings/whatsapp/web/disconnect",
      "post /api/v1/admin/settings/whatsapp/send-test",
      // #233: Company settings B - notifications, document look, job demo and the logo; the utility portal's providers and settings
      "get /api/v1/admin/settings/notifications",
      "put /api/v1/admin/settings/notifications",
      "get /api/v1/admin/settings/pdf",
      "put /api/v1/admin/settings/pdf",
      "get /api/v1/admin/settings/pdf/context",
      "get /api/v1/admin/settings/job-demo",
      "post /api/v1/admin/settings/job-demo",
      "post /api/v1/admin/settings/company-profile/logo",
      "get /api/v1/utility/my-companies",
      "put /api/v1/utility/active-company",
      "get /api/v1/utility/settings",
      "put /api/v1/utility/settings",
      "get /api/v1/utility/settings/email",
      "put /api/v1/utility/settings/email",
      "post /api/v1/utility/settings/email/test",
      "get /api/v1/utility/settings/sms",
      "put /api/v1/utility/settings/sms",
      "post /api/v1/utility/settings/sms/test",
      "post /api/v1/utility/settings/sms/send-test",
      "get /api/v1/utility/settings/whatsapp",
      "put /api/v1/utility/settings/whatsapp",
      "post /api/v1/utility/settings/whatsapp/web/connect",
      "post /api/v1/utility/settings/whatsapp/web/disconnect",
      "post /api/v1/utility/settings/whatsapp/send-test",
      "get /api/v1/utility/settings/pdf",
      "put /api/v1/utility/settings/pdf",
      "get /api/v1/utility/settings/pdf/context",
      // #153: the company overrides and the bill (the global mount's /selling)
      "get /api/v1/global/selling/:companyId/overrides",
      "post /api/v1/global/selling/:companyId/overrides",
      "get /api/v1/global/selling/:companyId/billing",
      "post /api/v1/global/selling/overrides/:overrideId/revoke",
      // #204: the platform catalogue - /global/plans and /global/promo-codes, in the controllers' order
      "get /api/v1/global/plans",
      "get /api/v1/global/plans/for-sale",
      "post /api/v1/global/plans",
      "get /api/v1/global/plans/features",
      "post /api/v1/global/plans/features",
      "put /api/v1/global/plans/features/:key",
      "delete /api/v1/global/plans/features/:key",
      "get /api/v1/global/plans/:id",
      "put /api/v1/global/plans/:id",
      "put /api/v1/global/plans/:id/pricing",
      "post /api/v1/global/plans/:id/retire",
      "post /api/v1/global/plans/:id/unretire",
      "put /api/v1/global/plans/:id/features",
      "put /api/v1/global/plans/memberships/:membershipId/version",
      "get /api/v1/global/promo-codes",
      "post /api/v1/global/promo-codes",
      "put /api/v1/global/promo-codes/:id",
      "delete /api/v1/global/promo-codes/:id",
      "post /api/v1/global/promo-codes/:id/apply",
      "get /api/v1/global/promo-codes/:id/usages",
      // #205: the Cash & Bank core - /financial/accounts, /financial/payment-methods and /financial/bank-deposits on
      // both mounts, in the controller's order
      ...(["admin", "manager"] as const).flatMap((m) => [
        `get /api/v1/${m}/financial/accounts`,
        `get /api/v1/${m}/financial/accounts/:accountId`,
        `post /api/v1/${m}/financial/accounts`,
        `put /api/v1/${m}/financial/accounts/:accountId`,
        `post /api/v1/${m}/financial/accounts/:accountId/opening-balance`,
        `delete /api/v1/${m}/financial/accounts/:accountId`,
        `get /api/v1/${m}/financial/payment-methods`,
        `post /api/v1/${m}/financial/payment-methods`,
        `put /api/v1/${m}/financial/payment-methods/:methodId`,
        `delete /api/v1/${m}/financial/payment-methods/:methodId`,
        `get /api/v1/${m}/financial/bank-deposits`,
        `post /api/v1/${m}/financial/bank-deposits`,
        `delete /api/v1/${m}/financial/bank-deposits/:depositId`,
      ]),
      // #222: pm's invoices - the reads, send-reminder, cancel and DELETE on both mounts, in the controller's order. The
      // four other invoice writes stay on Express.
      ...(["admin", "manager"] as const).flatMap((m) => [
        `get /api/v1/${m}/financial/invoices/kpis`,
        `get /api/v1/${m}/financial/invoices`,
        `get /api/v1/${m}/financial/invoices/bulk-generate/preview`,
        `get /api/v1/${m}/financial/invoices/:invoiceId/reminder-context`,
        `post /api/v1/${m}/financial/invoices/:invoiceId/send-reminder`,
        `post /api/v1/${m}/financial/invoices/:invoiceId/cancel`,
        `get /api/v1/${m}/financial/invoices/:invoiceId`,
        `delete /api/v1/${m}/financial/invoices/:invoiceId`,
      ]),
    ].concat(movedAsStackRoutes()).sort());
  });

  it("the legacy app receives the request as Node made it: same own keys, Express 4 prototypes, extended query parsing", async () => {
    // A bare Express 4 probe app, so the request object itself can be read out from inside a handler.
    const { default: expressFactory } = await import("express");
    const { createGateway } = await import("@/gateway/create-gateway");
    const probe = () => {
      const app = expressFactory();
      app.get("/probe", (req, res) => {
        const chain: string[] = [];
        for (let p = Object.getPrototypeOf(req); p; p = Object.getPrototypeOf(p)) chain.push(p.constructor?.name ?? "?");
        res.json({
          query: req.query,
          // Reflect.ownKeys, not Object.keys (#103 entry condition 3): a symbol Express 5 left behind is seen too.
          ownRequestKeys: Reflect.ownKeys(req).map(String).sort(),
          ownResponseKeys: Reflect.ownKeys(res).map(String).sort(),
          requestIsExpress4: Object.getPrototypeOf(req) === app.request,
          responseIsExpress4: Object.getPrototypeOf(res) === app.response,
          chain,
          ip: req.ip,
          baseUrl: req.baseUrl,
          originalUrl: req.originalUrl,
        });
      });
      return app as never;
    };
    const p = await startArms(probe, (legacy) => createGateway(legacy, { logger: false }));
    try {
      const r = { method: "GET", path: "/probe?filter[status]=ACTIVE&page=2&tags=a&tags=b" };
      const before = await send(p.before, r);
      const after = await send(p.after, r);
      expect(comparable(after)).toEqual(comparable(before));
      expect(json(after)).toMatchObject({ query: { filter: { status: "ACTIVE" }, page: "2", tags: ["a", "b"] }, requestIsExpress4: true, responseIsExpress4: true });
    } finally {
      await p.close();
    }
  });

  it("404: an unknown path answers the legacy 404 handler's body and CORS headers", async () => {
    const a = await identical({ method: "GET", path: "/api/v1/no-such-route?x=1", headers: { origin: ORIGIN } });
    expect(a.status).toBe(404);
    expect(json(a)).toEqual({ error: "Route not found", path: "/api/v1/no-such-route?x=1" });
    expect(a.headers.find(([k]) => k.toLowerCase() === "access-control-allow-origin")?.[1]).toBe(ORIGIN);
  });

  it("401: no token, and an invalid token, answer the REAL authenticate's refusals", async () => {
    const none = await identical({ method: "GET", path: "/api/v1/admin/buildings", headers: { origin: ORIGIN } });
    expect(none.status).toBe(401);
    expect(json(none).code).toBe("NO_TOKEN");
    const bad = await identical({ method: "GET", path: "/api/v1/admin/buildings", headers: { authorization: "Bearer not-a-jwt" } });
    expect(bad.status).toBe(401);
    expect(json(bad).code).toBe("INVALID_TOKEN");
  });

  it("CORS: a whitelisted preflight, and a blocked origin answered by the legacy error middleware", async () => {
    const pre = await identical({ method: "OPTIONS", path: "/api/v1/admin/buildings", headers: { origin: ORIGIN, "access-control-request-method": "POST" } });
    expect(pre.status).toBe(204);
    const blocked = await identical({ method: "GET", path: "/api/v1/admin/buildings", headers: { origin: "https://not-allowed.example" } });
    expect(blocked.status).toBe(500);
    expect(json(blocked)).toEqual({ success: false, error: "Not allowed by CORS" }); // fileUploadErrorHandler answers it first
  });

  it("role and scope: an authenticated non-admin is refused by the admin mount's own authorize", async () => {
    const a = await identical({ method: "GET", path: "/api/v1/admin/buildings", headers: { "x-test-user": JSON.stringify({ ...ADMIN, role: "TENANT" }) } });
    expect(a.status).toBe(403);
  });

  it("a read answers identically (and is a 200)", async () => {
    // This file's own read (ADR-060): the real authenticate reads the login the token names, and the route reads its row.
    const path = `${HARNESS}/who`;
    const a = await identical({ method: "GET", path, headers: { authorization: `Bearer ${jwt.sign({ id: ADMIN.id, email: ADMIN.email, role: ADMIN.role, companyId: C, sv: 0 }, process.env.JWT_SECRET_KEY!, { expiresIn: "1h" })}` } });
    expect(a.status).toBe(200);
    expect(json(a)).toMatchObject({ authenticated: true, userId: ADMIN.id, role: "ADMIN" });
    const none = await identical({ method: "GET", path });
    expect([none.status, json(none).code]).toEqual([401, "NO_TOKEN"]);
    const health = await identical({ method: "GET", path: "/health" });
    expect(json(health)).toEqual({ status: "OK", timestamp: "2026-12-06T09:00:00.000Z", uptime: 42 });
  });

  // Re-aimed by ADR-060: the WaafiPay callback is NestJS's now, so the gateway alone is asked; what Express answered, header for
  // header, is recorded in waafipay-webhooks-handover.test.ts. Hormuud's webhook is NestJS's too, so the 50 MB limit of a fall-through is
  // asked of a webhook path nobody serves (the general limit leaves the webhooks out, so no RateLimit header differs): past the parser it is a 404.
  it("WaafiPay webhook: the signature check sees the IDENTICAL raw bytes through the gateway, and a tampered signature still fails", async () => {
    // Whitespace, key order and escapes a JSON.stringify of the parsed body would NOT reproduce.
    const body = Buffer.from('{ "event" : "payment.success",\n  "payment": {"amount": 10.50, "note": "caf\\u00e9 \\u2713"}, "z":1 }', "utf8");
    expect(JSON.stringify(JSON.parse(body.toString("utf8")))).not.toBe(body.toString("utf8"));
    const { after: ok } = await both({ method: "POST", path: "/api/v1/webhooks/waafipay/callback", headers: signed(body), body });
    expect(json(ok)).toEqual({ signature: { ok: true }, rawBodyIsBuffer: true, rawBodySha256: sha256(body), rawBodyLength: body.length, parsedEvent: "payment.success" });
    const { after: tampered } = await both({ method: "POST", path: "/api/v1/webhooks/waafipay/callback", headers: signed(body, "the-wrong-secret"), body });
    expect(json(tampered).signature).toEqual({ ok: false, reason: "invalid webhook signature" });
  });

  it("the 50 MB limit: a 5 MB signed JSON body passes whole; a 51 MB body is refused identically", async () => {
    const filler = "x".repeat(5 * 1024 * 1024);
    const big = Buffer.from(JSON.stringify({ event: "payment.success", filler }), "utf8");
    expect(big.length).toBeGreaterThan(5 * 1024 * 1024);
    const { after: a } = await both({ method: "POST", path: "/api/v1/webhooks/waafipay/callback", headers: signed(big), body: big });
    expect(json(a)).toMatchObject({ signature: { ok: true }, rawBodySha256: sha256(big), rawBodyLength: big.length });
    const through = await identical({ method: "POST", path: "/api/v1/webhooks/no-such-json", headers: { "content-type": "application/json", "content-length": big.length }, body: big });
    expect([through.status, json(through).error]).toEqual([404, "Route not found"]); // the 404 handler's own words, past the parser
    // The urlencoded parser's limit is the same 50 MB: a 2 MB form reaches the route (it answers 404 there, past the parser).
    const form = Buffer.from(`a=${"y".repeat(2 * 1024 * 1024)}`);
    const f = await identical({ method: "POST", path: "/api/v1/no-such-form", headers: { "content-type": "application/x-www-form-urlencoded", "content-length": form.length }, body: form });
    expect(f.status).toBe(404);
    const huge = Buffer.from(JSON.stringify({ event: "payment.success", filler: "x".repeat(51 * 1024 * 1024) }), "utf8");
    const refused = await identical({ method: "POST", path: "/api/v1/webhooks/no-such-json", headers: { "content-type": "application/json", "content-length": huge.length }, body: huge });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).not.toBe(404);
    const { after: refusedByNest } = await both({ method: "POST", path: "/api/v1/webhooks/waafipay/callback", headers: signed(huge), body: huge });
    expect(comparable(refusedByNest)).toEqual(comparable(refused)); // the same parser refuses it
  }, 120_000);

  // The product's uploads are NestJS's, each proved by its own test; this one is the file's own (ADR-060), behind the product's
  // multer (singleFileUpload) and this file's storage stand-in: a body the gateway does not route reaches Express whole.
  it("multipart: an uploaded image reaches storage byte-identical on both arms", async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.createHash("sha512").update("gateway").digest(), Buffer.alloc(300 * 1024, 7)]);
    const boundary = "----gateway-fall-through-boundary";
    const multipart = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\nTRANSFER_DEED\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="deed.png"\r\nContent-Type: image/png\r\n\r\n`),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    h.stored = [];
    const a = await identical({
      method: "POST",
      path: `${HARNESS}/upload`,
      headers: { "content-type": `multipart/form-data; boundary=${boundary}`, "content-length": multipart.length, "x-test-user": JSON.stringify(ADMIN) },
      body: multipart,
    });
    expect(a.status).toBe(201);
    expect(h.stored).toEqual([
      { sha256: sha256(png), size: png.length, originalname: "deed.png", mimetype: "image/png" },
      { sha256: sha256(png), size: png.length, originalname: "deed.png", mimetype: "image/png" },
    ]);
  });

  // Every write this case once used is NestJS's now, so the write is the file's own (ADR-060): it moves a sale and leaves its event.
  it("a write answers identically and leaves identical rows", async () => {
    const body = Buffer.from(JSON.stringify({ note: "Papers are with the notary" }));
    const r = { method: "POST", path: `${HARNESS}/deals/${DEAL}/start-closing`, headers: { "content-type": "application/json", "content-length": body.length, "x-test-user": JSON.stringify(ADMIN) }, body };
    const noIds = (list: Array<Record<string, unknown>>) => list.map(({ id: _id, ...row }) => row);
    const rows = async () => ({ deals: noIds(await h.db.asGlobalClient.deal.findMany({})), events: noIds(await h.db.asGlobalClient.dealEvent.findMany({})) });
    fresh();
    const before = await send(arms.before, r);
    const rowsBefore = await rows();
    fresh();
    const after = await send(arms.after, r);
    const rowsAfter = await rows();
    expect(comparable(after)).toEqual(comparable(before));
    expect(before.status).toBe(200);
    expect([rowsBefore.deals.length, rowsBefore.events.length]).toEqual([1, 1]);
    expect(rowsBefore.deals[0]).toMatchObject({ state: "CLOSING" });
    expect(rowsBefore.events[0]).toMatchObject({ fromState: "RESERVATION", toState: "CLOSING", note: "Papers are with the notary" });
    expect(rowsAfter).toEqual(rowsBefore);
    const refused = await identical({ ...r, headers: { ...r.headers, "x-test-user": JSON.stringify({ ...ADMIN, role: "TENANT" }) } });
    expect(refused.status).toBe(403); // the guards in front of it run too, and nothing is saved
    expect(noIds(await h.db.asGlobalClient.deal.findMany({}))[0]).toMatchObject({ state: "RESERVATION" });
  });

  it("the rate limiter: both arms refuse the same request number with the same 429", async () => {
    let n = 0;
    for (;;) {
      n++;
      const { before, after } = await both({ method: "GET", path: "/api/v1/no-such-route" });
      expect(comparable(after)).toEqual(comparable(before));
      if (before.status === 429) break;
      expect(n).toBeLessThan(150);
    }
    expect(n).toBeGreaterThan(1);
  }, 120_000);
});
