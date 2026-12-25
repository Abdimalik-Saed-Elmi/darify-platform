import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import type express from "express";

/**
 * P2-03: EVERY READ ROUTE OF THE APPLICATION ANSWERS THE SAME THROUGH THE GATEWAY AS WITHOUT IT.
 *
 * Every GET registration the legacy app serves - enumerated from the app's own router, not from a list
 * - is sent to BEFORE (`http.createServer(app)`, src/index.ts before P2-03) and AFTER (the NestJS
 * gateway with the app as its fallback, src/index.ts now), each from a freshly and identically seeded
 * database, as the user its mount serves. The two raw answers - status, status message, every header
 * in wire order (Date masked), body bytes - must be identical, for EVERY route.
 *
 * And the swept set must contain every one of the 452 reads in scripts/m2/route-inventory.json - the
 * route set the coverage gate counts - so "all 452 read routes pass through the gateway" is checked
 * against the gate's own denominator rather than asserted.
 *
 * The answers are NOT checked for being right - the A/B comparator lanes and the characterisation
 * suites do that. This checks the one claim P2-03 makes: the gateway changes no answer.
 *
 * Harness, declared: the in-memory database (fresh per request and per arm); `authenticate` takes the
 * user from `x-test-user`; Date frozen, process.uptime() and process.memoryUsage() constant; and the rate limiters' `max`
 * raised so that ~470 requests per arm are not all answered 429 (its own refusal is compared, byte for
 * byte, in gateway-fall-through.test.ts with the real limit).
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "gateway-read-sweep-test-secret-at-least-32-chars";
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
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
vi.mock("express-rate-limit", async (importActual) => {
  const actual = await importActual<typeof import("express-rate-limit")>();
  // The route-level limiters (src/lib/route-limiters.ts, settings.Routes.ts) are module singletons that BOTH arms share, so a count kept
  // per IP would give the second arm one request fewer `RateLimit-Remaining`. Keyed by the arm's own
  // listening port as well, each arm counts only its own requests - the request itself is unchanged.
  const raised = ((opts: Record<string, unknown>) =>
    actual.rateLimit({
      ...opts,
      max: 1_000_000,
      keyGenerator: (req: express.Request) => `${req.ip}|${req.socket.localPort}`,
      validate: false,
    } as never)) as typeof actual.rateLimit;
  return { ...actual, default: raised, rateLimit: raised };
});
vi.mock("whatsapp-web.js", () => {
  class Client {
    on() {
      return this;
    }
    async initialize() {
      throw new Error("no browser in the gateway sweep");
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
import { fillPath, listRoutes } from "@/test-support/express-routes";
import { comparable, send, startArms, type Arms, type RawAnswer, type RawRequest } from "@/test-support/gateway-arms";
import { movedReadPaths } from "./moved-routes";

const C = "665f0000000000000000c001";
const IDS = {
  buildingId: "665f0000000000000000b001",
  branchId: "665f0000000000000000b001",
  unitId: "665f0000000000000000d001",
  tenantId: "665f0000000000000000e001",
  leaseId: "665f0000000000000000f001",
  ownerId: "665f0000000000000000a0b1",
  invoiceId: "665f00000000000000001001",
  accountId: "665f00000000000000002001",
  companyId: C,
};
const USERS: Record<string, Record<string, unknown>> = {
  ADMIN: { id: "665f0000000000000000a001", email: "a@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  MANAGER: { id: "665f0000000000000000a002", email: "m@x.test", name: "Maxamed", role: "MANAGER", companyId: C, buildingIds: [IDS.buildingId] },
  TENANT: { id: "665f0000000000000000a003", email: "t@x.test", name: "Hodan", role: "TENANT", companyId: C },
  PROPERTY_OWNER: { id: IDS.ownerId, email: "o@x.test", name: "Owner One", role: "PROPERTY_OWNER", companyId: C },
  GLOBAL_ADMIN: { id: "665f0000000000000000a005", email: "g@x.test", name: "Global", role: "GLOBAL_ADMIN" },
  UTILITY_ADMIN: { id: "665f0000000000000000a006", email: "u@x.test", name: "Utility", role: "UTILITY_ADMIN", companyId: C },
};
/** The user each mount serves; the auth and settings mounts are reached as a company admin. */
function userFor(p: string): Record<string, unknown> {
  if (p.startsWith("/api/v1/manager")) return USERS.MANAGER;
  if (p.startsWith("/api/v1/tenant")) return USERS.TENANT;
  if (p.startsWith("/api/v1/property-owner")) return USERS.PROPERTY_OWNER;
  if (p.startsWith("/api/v1/global")) return USERS.GLOBAL_ADMIN;
  if (p.startsWith("/api/v1/utility")) return USERS.UTILITY_ADMIN;
  return USERS.ADMIN;
}

function fresh() {
  const db = new FakePrisma({ schema: true });
  db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  for (const u of Object.values(USERS)) db.seed("user", { ...u, buildingIds: undefined, isDeleted: false, isActive: true });
  db.seed("building", { id: IDS.buildingId, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  db.seed("unit", { id: IDS.unitId, companyId: C, buildingId: IDS.buildingId, unitNumber: "101", floorNumber: 1, status: "OCCUPIED", rentAmount: 500, isDeleted: false });
  db.seed("tenant", { id: IDS.tenantId, companyId: C, userId: USERS.TENANT.id, displayName: "Hodan Ali", isActive: true, isDeleted: false });
  db.seed("lease", { id: IDS.leaseId, companyId: C, unitId: IDS.unitId, startDate: new Date("2025-01-01T00:00:00Z"), endDate: new Date("2026-12-31T00:00:00Z"), rentAmount: 500, status: "ACTIVE", occupantType: "TENANT", isDeleted: false });
  db.seed("leaseTenant", { companyId: C, leaseId: IDS.leaseId, tenantId: IDS.tenantId, isDeleted: false });
  db.seed("ownership", { companyId: C, unitId: IDS.unitId, ownerId: IDS.ownerId, startDate: new Date("2024-01-01T00:00:00Z"), isActive: true, isDeleted: false });
  db.seed("invoice", { id: IDS.invoiceId, companyId: C, unitId: IDS.unitId, tenantId: IDS.tenantId, leaseId: IDS.leaseId, invoiceNumber: "INV-25-000001", totalAmount: 500, rentAmount: 500, paidAmount: 0, balance: 500, status: "PENDING", isDeleted: false, invoiceDate: new Date("2025-03-01T00:00:00Z"), dueDate: new Date("2025-03-05T00:00:00Z") });
  db.seed("account", { id: IDS.accountId, companyId: C, name: "Cash", type: "CASH", balance: 0, openingBalance: 0, isActive: true, isDeleted: false });
  db.seed("rentalProfile", { companyId: C, unitId: IDS.unitId, status: "OCCUPIED" });
  db.seed("managementMandate", { companyId: C, unitId: IDS.unitId, representativeOwnerUserId: IDS.ownerId, startDate: new Date("2024-01-01T00:00:00Z"), endDate: null, isActive: true, origin: "RECORDED", feesAreAssumed: false, periodApportionment: "WHOLE_PERIOD", isDeleted: false });
  h.db = db;
}

/** Where two answers part: the status, each header that differs, and the body around the first differing byte. */
function describeDifference(p: string, before: RawAnswer, after: RawAnswer): string {
  const lines = [p];
  if (before.status !== after.status) lines.push(`  status ${before.status} -> ${after.status}`);
  const hb = before.headers.map(([k, v]) => `${k}: ${v}`);
  const ha = after.headers.map(([k, v]) => `${k}: ${v}`);
  for (let i = 0; i < Math.max(hb.length, ha.length); i++) if (hb[i] !== ha[i]) lines.push(`  header[${i}] ${hb[i] ?? "<none>"} -> ${ha[i] ?? "<none>"}`);
  let at = 0;
  while (at < before.body.length && at < after.body.length && before.body[at] === after.body[at]) at++;
  if (at < before.body.length || at < after.body.length) {
    lines.push(`  body differs at byte ${at}: ${before.body.subarray(Math.max(0, at - 40), at + 60).toString("utf8")} -> ${after.body.subarray(Math.max(0, at - 40), at + 60).toString("utf8")}`);
  }
  return lines.join("\n");
}

let arms: Arms;
let gets: string[] = [];
const realConnect = net.Socket.prototype.connect;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T09:00:00.000Z") });
  vi.spyOn(process, "uptime").mockReturnValue(42);
  // GET /global/settings/health reports process.memoryUsage(): a process measurement, constant here.
  vi.spyOn(process, "memoryUsage").mockReturnValue({ rss: 1, heapTotal: 2, heapUsed: 3, external: 4, arrayBuffers: 5 } as never);
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    const opts = (typeof first === "object" && first ? first : {}) as { host?: string; path?: string };
    const host = opts.host ?? (typeof args[1] === "string" ? (args[1] as string) : undefined);
    const loopback = !!opts.path || (!!host && ["127.0.0.1", "localhost", "::1"].includes(host));
    if (!loopback) {
      process.nextTick(() => this.destroy(new Error(`network refused in the gateway sweep: ${host ?? "unknown"}`)));
      return this;
    }
    return (realConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;
  (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { createGateway } = await import("@/gateway/create-gateway");
  const enumerate = createLegacyExpressApp().app as unknown as { _router: never };
  gets = [...new Set(listRoutes(enumerate._router).filter((r) => r.method === "GET").map((r) => r.path))].filter((p) => p !== "*");
  arms = await startArms(() => createLegacyExpressApp().app as never, (legacy) => createGateway(legacy, { logger: false }));
}, 180_000);

afterAll(async () => {
  await arms?.close();
  net.Socket.prototype.connect = realConnect;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("P2-03 gateway shell: every read route answers byte-identically through the gateway", () => {
  // 453 since GET /auth/app (the login's own authenticator app) joined the 452 of P2-03.
  it("the swept set holds every one of the coverage gate's 453 reads (scripts/m2/route-inventory.json)", () => {
    const inventory = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "..", "scripts", "m2", "route-inventory.json"), "utf8")) as { totals: { reads: number }; groups: Array<{ paths: string[] }> };
    const reads = inventory.groups.flatMap((g) => g.paths).filter((p) => p.startsWith("GET ")).map((p) => p.slice(4));
    expect(reads.length).toBe(453);
    expect(inventory.totals.reads).toBe(453);
    // #104: a read NestJS serves left the legacy app's router; it is swept by its own recording
    // (facilities-rest-handover.test.ts), and it is still one of the 452 - read off the gateway's own router.
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const nestGets = [...new Set(stack.filter((l) => l.route?.methods.get).map((l) => l.route!.path))];
    expect(nestGets.filter((p) => gets.includes(p))).toEqual([]);
    expect(reads.filter((p) => !gets.includes(p) && !nestGets.includes(p))).toEqual([]);
    expect(reads.filter((p) => nestGets.includes(p)).sort()).toEqual([
      // #110: the association's business-door periods read (business-doors-handover.test.ts).
      "/api/v1/admin/associations/buildings/:buildingId/attachments",
      // #163: the twelve maintenance-request reads of the five registrations, the costs read on both mounts included (maintenance-handover.test.ts).
      "/api/v1/admin/branches/:branchId/maintenance-requests",
      "/api/v1/admin/branches/:branchId/maintenance-requests/:maintenanceId",
      // #108: the ten unit reads - the three building-unit registrations and /units on both mounts (units-handover.test.ts).
      "/api/v1/admin/branches/:branchId/units",
      "/api/v1/admin/branches/:branchId/units/:unitId",
      "/api/v1/admin/buildings/:buildingId/maintenance-requests",
      "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId",
      "/api/v1/admin/buildings/:buildingId/units",
      "/api/v1/admin/buildings/:buildingId/units/:unitId",
      "/api/v1/admin/facilities",
      "/api/v1/admin/facilities/:facilityId",
      // #205: the four Cash & Bank reads on both mounts - the accounts, one account with its movements, the Transfers,
      // the payment methods. No recording: each is a read-back of the write comparator's M01 scenarios
      // (scenarios-{admin,manager}-financial-*.json), judged pin against head on both mounts, and the admin accounts
      // reads and the Transfers list are the golden master's (stage 04 and step C1).
      "/api/v1/admin/financial/accounts",
      "/api/v1/admin/financial/accounts/:accountId",
      "/api/v1/admin/financial/bank-deposits",
      // #222: the five invoice reads on both mounts. The list, one Invoice and the KPIs are read-backs of the write
      // comparator's M02 scenarios (scenarios-{admin,manager}-financial-invoices-*.json); the golden master reads the list,
      // every Invoice and the bulk preview (stage 01).
      "/api/v1/admin/financial/invoices",
      "/api/v1/admin/financial/invoices/:invoiceId",
      "/api/v1/admin/financial/invoices/:invoiceId/reminder-context",
      "/api/v1/admin/financial/invoices/bulk-generate/preview",
      "/api/v1/admin/financial/invoices/kpis",
      "/api/v1/admin/financial/payment-methods",
      // #214: the four HRM people reads - the designations and staff lists and one of each (hr-people-handover.test.ts).
      "/api/v1/admin/hrm/designations",
      "/api/v1/admin/hrm/designations/:designationId",
      "/api/v1/admin/hrm/staff",
      "/api/v1/admin/hrm/staff/:employeeId",
      // #189: the ten reference-list reads - /units-of-measure, /suppliers, /inventory/categories (and one), /pos/products/categories, on both mounts (reference-lists-handover.test.ts).
      "/api/v1/admin/inventory/categories",
      "/api/v1/admin/inventory/categories/:categoryId",
      "/api/v1/admin/maintenance-requests",
      "/api/v1/admin/maintenance-requests/:maintenanceId",
      "/api/v1/admin/maintenance-requests/:maintenanceId/costs",
      // #106: the two Persons reads (persons-handover.test.ts).
      "/api/v1/admin/persons",
      "/api/v1/admin/persons/:personId",
      // #110: the business-door periods reads of pm and sales (and the association's, first in order) (business-doors-handover.test.ts).
      "/api/v1/admin/pm/buildings/:buildingId/attachments",
      "/api/v1/admin/pos/products/categories",
      "/api/v1/admin/sales/buildings/:buildingId/attachments",
      // #194: the five sales title-chain and inventory-item reads - the rules, a Unit's chain, a chain, its completeness, a Unit's inventory periods (sales-title-handover.test.ts).
      "/api/v1/admin/sales/title/chains/:chainId",
      "/api/v1/admin/sales/title/chains/:chainId/completeness",
      "/api/v1/admin/sales/title/rules",
      "/api/v1/admin/sales/title/units/:unitId/chain",
      "/api/v1/admin/sales/units/:unitId/inventory-items",
      // #221: the five company-settings reads - e-mail, the e-mail templates (and one), SMS, WhatsApp (company-settings-a-handover.test.ts).
      "/api/v1/admin/settings/email",
      "/api/v1/admin/settings/email-templates",
      "/api/v1/admin/settings/email-templates/:id",
      // #233: the four admin reads of company settings B, and the utility portal's seven below (company-settings-b-handover.test.ts).
      "/api/v1/admin/settings/job-demo",
      "/api/v1/admin/settings/notifications",
      "/api/v1/admin/settings/pdf",
      "/api/v1/admin/settings/pdf/context",
      "/api/v1/admin/settings/sms",
      "/api/v1/admin/settings/whatsapp",
      "/api/v1/admin/suppliers",
      // #203: the six tenant reads - the list, one Tenant and its documents, both mounts (tenants-handover.test.ts).
      "/api/v1/admin/tenants",
      "/api/v1/admin/tenants/:tenantId",
      "/api/v1/admin/tenants/:tenantId/documents",
      // #105: the four unit-type reads, both mounts (unit-types-handover.test.ts).
      "/api/v1/admin/unit-types",
      "/api/v1/admin/unit-types/:unitTypeId",
      "/api/v1/admin/units",
      "/api/v1/admin/units-of-measure",
      "/api/v1/admin/units/:unitId",
      // #204: the six reads of the platform catalogue (platform-catalogue-handover.test.ts).
      "/api/v1/global/plans",
      "/api/v1/global/plans/:id",
      "/api/v1/global/plans/features",
      "/api/v1/global/plans/for-sale",
      "/api/v1/global/promo-codes",
      "/api/v1/global/promo-codes/:id/usages",
      // #153: the two global/selling reads - the overrides and the bill (overrides-handover.test.ts).
      "/api/v1/global/selling/:companyId/billing",
      "/api/v1/global/selling/:companyId/overrides",
      "/api/v1/manager/buildings/:buildingId/maintenance-requests",
      "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId",
      "/api/v1/manager/buildings/:buildingId/units",
      "/api/v1/manager/buildings/:buildingId/units/:unitId",
      "/api/v1/manager/facilities",
      "/api/v1/manager/facilities/:facilityId",
      "/api/v1/manager/financial/accounts",
      "/api/v1/manager/financial/accounts/:accountId",
      "/api/v1/manager/financial/bank-deposits",
      "/api/v1/manager/financial/invoices",
      "/api/v1/manager/financial/invoices/:invoiceId",
      "/api/v1/manager/financial/invoices/:invoiceId/reminder-context",
      "/api/v1/manager/financial/invoices/bulk-generate/preview",
      "/api/v1/manager/financial/invoices/kpis",
      "/api/v1/manager/financial/payment-methods",
      "/api/v1/manager/inventory/categories",
      "/api/v1/manager/inventory/categories/:categoryId",
      "/api/v1/manager/maintenance-requests",
      "/api/v1/manager/maintenance-requests/:maintenanceId",
      "/api/v1/manager/maintenance-requests/:maintenanceId/costs",
      "/api/v1/manager/pos/products/categories",
      "/api/v1/manager/suppliers",
      "/api/v1/manager/tenants",
      "/api/v1/manager/tenants/:tenantId",
      "/api/v1/manager/tenants/:tenantId/documents",
      "/api/v1/manager/unit-types",
      "/api/v1/manager/unit-types/:unitTypeId",
      "/api/v1/manager/units",
      "/api/v1/manager/units-of-measure",
      "/api/v1/manager/units/:unitId",
      "/api/v1/utility/my-companies",
      "/api/v1/utility/settings",
      "/api/v1/utility/settings/email",
      "/api/v1/utility/settings/pdf",
      "/api/v1/utility/settings/pdf/context",
      "/api/v1/utility/settings/sms",
      "/api/v1/utility/settings/whatsapp",
    ].concat(movedReadPaths()).sort());
  });

  it("every GET registration: same status, headers and body bytes on both arms", async () => {
    const differ: string[] = [];
    const statuses: Record<number, number> = {};
    const answered: Record<string, { status: number; bytes: number }> = {};
    for (const p of gets) {
      const r: RawRequest = { method: "GET", path: fillPath(p, IDS), headers: { "x-test-user": JSON.stringify(userFor(p)) } };
      fresh();
      const before = await send(arms.before, r);
      fresh();
      const after = await send(arms.after, r);
      statuses[before.status] = (statuses[before.status] ?? 0) + 1;
      answered[p] = { status: before.status, bytes: before.body.length };
      if (JSON.stringify(comparable(after)) !== JSON.stringify(comparable(before))) {
        differ.push(describeDifference(p, before, after));
      }
    }
    if (process.env.P2_03_SWEEP_OUT) {
      fs.writeFileSync(process.env.P2_03_SWEEP_OUT, `${JSON.stringify({ routes: gets.length, statuses, differing: differ.length, answered }, null, 1)}\n`);
    }
    console.info(`[gateway sweep] ${gets.length} GET registrations; statuses ${JSON.stringify(statuses)}; differing ${differ.length}`);
    // #104: the four facility reads NestJS serves left the legacy app's router (the first test holds them to the 452);
    // #106: and the two Persons reads; #105: and the four unit-type reads; #108: and the ten unit reads; #110: and the three
    // business-door periods reads; #163: and the twelve maintenance-request reads; #153: and the two global/selling reads;
    // #189: and the ten reference-list reads; #194: and the five sales title-chain and inventory-item reads; #203: and the
    // six tenant reads; #204: and the six platform-catalogue reads; #205: and the eight Cash & Bank reads; #214: and the
    // four HRM people reads; #221: and the five company-settings reads; #222: and the ten invoice reads;
    // #233: and eleven more settings reads, seven of them the utility portal's.
    // ADR-060: and every read the six lanes have moved since (./moved-routes).
    expect(gets.length).toBeGreaterThanOrEqual(452 - 4 - 2 - 4 - 10 - 3 - 12 - 2 - 10 - 5 - 6 - 6 - 8 - 4 - 5 - 10 - 11 - movedReadPaths().length);
    expect(differ, differ.join("\n")).toEqual([]);
  }, 900_000);
});
