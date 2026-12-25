import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import express from "express";

/**
 * Brief 9 E, the proof (section SW): a Company whose Current Use of assoc (or sales) is NONE reaches no
 * association (or sales) data by any route of the admin API.
 *
 * It drives the routes as the REAL binders bind them (src/routes/nest/binders), behind the admin mount's guards, with the real
 * authorize, writable-Company and module gates; only `authenticate` is replaced by a stub that sets req.user from a header, and the
 * in-memory client stands in for prisma. Every client access is recorded, so "reaches no data" is
 * measured: a refused request touches no assoc or sales model at all.
 *
 * The routes are not a hand-kept list: they are read from the binders, and from the gateway's last step for any it
 * answers under /api/v1/admin (test-support/express-routes).
 * Lives under src/routes/** (the composition root), the one place that may import every area.
 */

const h = vi.hoisted(() => {
  // src/lib/config.ts exits without a signing key; the stubbed authenticate never verifies a token, so
  // a throwaway random value generated per run is enough (no secret is written anywhere).
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = Array.from({ length: 48 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  return {
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  touched: new Set<string>(),
  };
});
vi.mock("@/lib/prisma", () => {
  const spy = (target: object): object =>
    new Proxy(target, {
      get(t, p) {
        if (typeof p === "string" && !p.startsWith("$")) h.touched.add(p);
        const v = (t as Record<string | symbol, unknown>)[p];
        if (p === "$transaction" && typeof v === "function") {
          return (arg: unknown, ...rest: unknown[]) =>
            typeof arg === "function" ? (v as Function).call(t, (tx: object) => (arg as Function)(spy(tx)), ...rest) : (v as Function).call(t, arg, ...rest);
        }
        return v;
      },
    });
  return { default: new Proxy({}, { get: (_t, p) => (spy(h.db.asGlobalClient as unknown as object) as Record<string | symbol, unknown>)[p] }) };
});
vi.mock("@/middlewares/auth", async (importActual) => {
  const actual = await importActual<typeof import("@/middlewares/auth")>();
  return {
    ...actual,
    authenticate: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      const raw = req.header("x-test-user");
      if (raw) (req as unknown as { user: unknown }).user = JSON.parse(raw);
      next();
    },
  };
});
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { boundRouter } from "@/test-support/bound-chain";
import { fillPath, listRoutes, listRoutesUnder, type ListedRoute } from "@/test-support/express-routes";
import { AREA_REGISTER } from "@/architecture/area-register";
import { readSourceFiles } from "@/architecture/load-repo";
import { RecordNotInScope, requireInScope, accessRefusalBody } from "@/platform/access/access-refusal";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { RequestMethod, type DynamicModule } from "@nestjs/common";

// The books read the modules through their ports (P2-1); plug them in as src/index.ts does: the Ledger Account
// history names Suppliers and Tenants through them (slice 7a).
registerBooksModulePorts();

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
const ADMIN = { id: "665f0000000000000000a001", email: "a@x.test", name: "Ayan", role: "ADMIN", companyId: C };
const MANAGER = { id: "665f0000000000000000a002", email: "m@x.test", name: "Bile", role: "MANAGER", companyId: C };
const UNIT = "665f0000000000000000u001".replace("u", "0");
const ASSOCIATION = "665f0000000000000000b0a1";
const BANK = "665f0000000000000000ac01";
const BANK_LEDGER = "665f0000000000000000ac02";
const ENTRY = "665f0000000000000000ac03";

const delegate = (m: string) => m.charAt(0).toLowerCase() + m.slice(1);
const MODELS = {
  assoc: new Set(AREA_REGISTER.filter((e) => e.area === "assoc").map((e) => delegate(e.model))),
  sales: new Set(AREA_REGISTER.filter((e) => e.area === "sales").map((e) => delegate(e.model))),
};

let base = "";
let server: http.Server;
let allRoutes: ListedRoute[] = [];
let onExpress: ListedRoute[] = [];
let switchedRouters: { module: "assoc" | "sales"; file: string; router: unknown }[] = [];
let handoverRouter: unknown;
let historyRouter: unknown;
let moduleAccessRouter: unknown;

/**
 * ADR-060: the routes of Real Estate that NestJS serves, as a router: each route the real binder binds, behind the guards that
 * binder puts in front of it, then its controller's method with the handlers its module gives it. So what this file proves of
 * the switch is still proved of the routes that serve sales, and a route the binder adds is proved with them.
 */
async function salesAsBound(): Promise<express.Router> {
  const { salesBinder } = await import("@/routes/nest/binders/sales");
  type Method = "get" | "post" | "patch";
  const nameOf = (r: { path: string; method: number }) => `${RequestMethod[r.method].toLowerCase()} /${r.path.replace(/^api\/v1\/admin\//, "")}`;
  const handlers: Record<string, express.RequestHandler> = {};
  for (const module of salesBinder.modules() as DynamicModule[]) {
    const [provider] = module.providers as { useValue: unknown }[];
    for (const Controller of module.controllers as (new (handlers: unknown) => Record<string, express.RequestHandler>)[]) {
      const controller = new Controller(provider.useValue);
      for (const name of Object.getOwnPropertyNames(Controller.prototype).filter((n) => n !== "constructor")) {
        const path = Reflect.getMetadata("path", Controller.prototype[name]) as string;
        handlers[nameOf({ path, method: Reflect.getMetadata("method", Controller.prototype[name]) as number })] = (req, res, next) => controller[name](req, res, next);
      }
    }
  }
  const router = express.Router();
  salesBinder.bind({
    adminChain: [],
    legacyChain: (guards: express.RequestHandler[]) => guards,
    gateway: { use: () => undefined },
    consumer: {
      apply: (guards: express.RequestHandler[]) => ({
        forRoutes: (...routes: { path: string; method: number }[]) => {
          for (const r of routes) {
            const [method, path] = nameOf(r).split(" ") as [Method, string];
            router[method](path, ...guards, handlers[nameOf(r)]);
            delete handlers[nameOf(r)];
          }
        },
      }),
    },
  } as never);
  // A route a controller serves and the binder leaves out would have no switch in front of it.
  if (Object.keys(handlers).length > 0) throw new Error(`binders/sales.ts binds no guards for ${Object.keys(handlers).join(", ")}`);
  return router;
}

beforeAll(async () => {
  // ADR-060: the Express admin router is gone. What it still held, the admin mount's guards, is this router's, in the product's
  // order (src/routes/nest/ported-routes.ts, adminChain); the routes below are mounted behind them.
  const { authenticate: authn, authorize: authz } = await import("@/middlewares/auth");
  const { requireWritableCompany: writable } = await import("@/middlewares/company-access");
  const { UserRole } = await import("@prisma/client");
  const guards = [authn, writable, authz(UserRole.ADMIN)];
  const adminRoutes = express.Router();
  adminRoutes.use(...guards);
  // ADR-060: the association routes are NestJS's (src/routes/nest/binders/associations.ts); their four Express routers are gone.
  // They are mounted here as the binder binds them: behind the admin mount's guards, then the guards the REAL binder puts in
  // front of each, then the NestJS controllers built as their modules build them.
  const { associationsBinder } = await import("@/routes/nest/binders/associations");
  const { associationsHandlers } = await import("@/business/assoc/associations/associations.module");
  const { AssociationsController } = await import("@/business/assoc/associations/presentation/associations.controller");
  const { leviesHandlers } = await import("@/business/assoc/levies/levies.module");
  const { LeviesController } = await import("@/business/assoc/levies/presentation/levies.controller");
  const associationsAsBound = boundRouter(associationsBinder, [new AssociationsController(associationsHandlers), new LeviesController(leviesHandlers)], "api/v1/admin");
  adminRoutes.use(associationsAsBound);
  const imp = async (file: string) => (await import(/* @vite-ignore */ file)).default as unknown;
  switchedRouters = [
    { module: "assoc", file: "src/routes/nest/binders/associations.ts", router: associationsAsBound },
    { module: "sales", file: "src/routes/nest/binders/sales.ts", router: await salesAsBound() },
  ];
  const handover = await import("@/routes/unit-handover-ports");
  // #207 (P3 M05): POST /units/:unitId/handover is NestJS's (src/routes/nest/binders/ownership.ts). Its Express router is
  // gone; the handover is mounted here as the binder chains it - behind the admin mount's guards, the SAME Module switch
  // (src/routes/unit-handover-ports.ts, unitHandoverSwitch), then the NestJS controller built as its module builds it - so what this file proves of the
  // switch is still proved of the route that serves it.
  const { ownershipWriteHandlers } = await import("@/business/core/ownership-writes/ownership-writes.module");
  const { OwnershipWritesController } = await import("@/business/core/ownership-writes/presentation/ownership-writes.controller");
  const nestHandover = new OwnershipWritesController(ownershipWriteHandlers(handover.UNIT_HANDOVER_PORTS));
  const handoverAsBound = express.Router({ mergeParams: true });
  handoverAsBound.post("/", handover.unitHandoverSwitch(), (req, res) => nestHandover.handover(req as never, res as never));
  adminRoutes.use("/units/:unitId/handover", handoverAsBound);
  handoverRouter = handoverAsBound;
  // ADR-060: so is GET /units/:unitId/history, behind the admin mount's guards alone, with no switch
  // (src/routes/nest/binders/property.ts).
  const historyAsBound = express.Router({ mergeParams: true });
  historyAsBound.get("/", (req, res) => nestHandover.history(req as never, res as never));
  adminRoutes.use("/units/:unitId/history", historyAsBound);
  historyRouter = historyAsBound;
  // ADR-060: so are both routes of /module-access, behind the admin mount's guards alone (src/routes/nest/binders/module-access.ts).
  const { moduleAccessHandlers } = await import("@/platform/entitlements/module-access.module");
  const { ModuleAccessController } = await import("@/platform/entitlements/presentation/module-access.controller");
  const nestModuleAccess = new ModuleAccessController(moduleAccessHandlers);
  const moduleAccessAsBound = express.Router();
  moduleAccessAsBound.get("/", (req, res) => void nestModuleAccess.get(req, res));
  moduleAccessAsBound.put("/users/:userId/:capability", (req, res) => void nestModuleAccess.setForUser(req, res));
  adminRoutes.use("/module-access", moduleAccessAsBound);
  moduleAccessRouter = moduleAccessAsBound;

  const boundSales = switchedRouters.find((s) => s.file.endsWith("binders/sales.ts"))!.router;
  // What the gateway's last step answers under this mount: nothing, which the enumeration below holds.
  const { createGatewayInput } = await import("@/routes/gateway-input");
  onExpress = listRoutesUnder(createGatewayInput().lastStep, "/api/v1/admin");
  allRoutes = [...onExpress, ...listRoutes(adminRoutes as never), ...listRoutes(boundSales as never)];
  const app = express();
  app.use(express.json());
  // #205: the Cash & Bank reads are NestJS's (src/business/books/cash-and-bank); the composition root serves them ahead of
  // the legacy router behind the admin mount's guards. Mounted here the same way - the same three guards, then the
  // controller as its module builds it - so "the surfaces teams forget" still reach the account by id and the list.
  const { CashAndBankController } = await import("@/business/books/cash-and-bank/presentation/cash-and-bank.controller");
  const { ServiceCashAndBankBooks } = await import("@/business/books/cash-and-bank/infrastructure/service.cash-and-bank-books");
  const cashAndBank = new CashAndBankController(new ServiceCashAndBankBooks());
  app.get("/api/v1/admin/financial/accounts", ...guards, (req, res) => void cashAndBank.listAccounts(req, res));
  app.get("/api/v1/admin/financial/accounts/:accountId", ...guards, (req, res) => void cashAndBank.getAccountById(req, res));
  // ADR-060: so are the reads of the books (src/business/books/accounting), behind the admin mount's guards alone
  // (src/routes/nest/binders/accounting.ts).
  const { accountingReadHandlers } = await import("@/business/books/accounting/accounting.module");
  const { AccountingReadsController } = await import("@/business/books/accounting/presentation/accounting-reads.controller");
  const books = new AccountingReadsController(accountingReadHandlers);
  app.get("/api/v1/admin/accounting/ledger-accounts/:ledgerAccountId/history", ...guards, (req, res) => void books.ledgerAccountHistory(req, res));
  app.get("/api/v1/admin/accounting/journal-entries/:entryId", ...guards, (req, res) => void books.journalEntry(req, res));
  // ADR-060: and the audit log (src/platform/audit-log), behind the same guards alone (src/routes/nest/binders/audit-log.ts).
  const { auditLogHandlers } = await import("@/platform/audit-log/audit-log.module");
  const { AuditLogController } = await import("@/platform/audit-log/presentation/audit-log.controller");
  const audit = new AuditLogController(auditLogHandlers);
  app.get("/api/v1/admin/audit-logs", ...guards, (req, res) => void audit.companyList(req, res));
  app.get("/api/v1/admin/audit-logs/stats", ...guards, (req, res) => void audit.companyStats(req, res));
  // ADR-060: so are the administrator's reports (src/business/pm/reports), behind the same guards (src/routes/nest/binders/reports.ts).
  const { reportsHandlers } = await import("@/business/pm/reports/reports.module");
  const { ReportsController } = await import("@/business/pm/reports/presentation/reports.controller");
  const reports = new ReportsController(reportsHandlers);
  app.get("/api/v1/admin/reports/account-statement", ...guards, (req, res) => void reports.adminReportAccountStatement(req, res));
  // ADR-060: and the message logs (src/platform/messaging), behind the same guards (src/routes/nest/binders/messaging.ts).
  const { messagingHandlers } = await import("@/platform/messaging/messaging.module");
  const { MessagingController } = await import("@/platform/messaging/presentation/messaging.controller");
  const messages = new MessagingController(messagingHandlers);
  app.get("/api/v1/admin/messages", ...guards, (req, res) => void messages.listOutboundMessages(req, res));
  app.get("/api/v1/admin/sms/messages", ...guards, (req, res) => void messages.listSmsMessages(req, res));
  // ADR-060: and Real Estate, behind the same guards.
  app.use("/api/v1/admin", ...guards, boundSales as express.Router);
  app.use("/api/v1/admin", adminRoutes);
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(500).json({ success: false, error: String(err) }));
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin`;
}, 180_000);
afterAll(() => server?.close());

const savedEnv = process.env.ENABLED_MODULES;
beforeEach(() => {
  process.env.ENABLED_MODULES = "assoc,sales";
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
  h.db.seed("user", { ...ADMIN, isDeleted: false, isActive: true });
  h.db.seed("user", { ...MANAGER, isDeleted: false, isActive: true });
  h.db.seed("unit", { id: UNIT, companyId: C, unitNumber: "305", floorNumber: 3, isDeleted: false });
  // Association data that a leak would show.
  h.db.seed("association", { id: ASSOCIATION, companyId: C, name: "Hodan Towers Owners", isDeleted: false });
  h.db.seed("unitEvent", { companyId: C, unitId: UNIT, type: "ROLE_ATTACHED", module: "assoc", sourceKind: "ASSOC_UNIT", occurredOn: new Date("2026-02-01T00:00:00Z"), summary: { role: "assoc" }, personIds: [] });
  // The association's Book (ADR-009): its bank Account, Ledger Account and one Journal Entry.
  h.db.seed("account", { id: BANK, companyId: C, name: "Hodan Towers OA bank", type: "BANK", balance: 0, openingBalance: 0, isActive: true, isDeleted: false, bookRef: `assoc:${ASSOCIATION}` });
  h.db.seed("ledgerAccount", { id: BANK_LEDGER, companyId: C, name: "Hodan Towers OA bank", code: "1101", kind: "ASSET", isActive: true, cashAndBankAccountId: BANK, bookRef: `assoc:${ASSOCIATION}` });
  h.db.seed("journalEntry", { id: ENTRY, companyId: C, date: new Date("2026-03-01T00:00:00Z"), memo: "Levy payment", sourceType: "LEVY_PAYMENT", isManual: false, bookRef: `assoc:${ASSOCIATION}` });
  // Traces in platform records.
  h.db.seed("auditLog", { companyId: C, action: "CREATE", entityType: "ASSOCIATION", entityId: ASSOCIATION, description: "Association Hodan Towers Owners created", isDeleted: false, timestamp: new Date("2026-02-01T00:00:00Z") });
  h.db.seed("auditLog", { companyId: C, action: "CREATE", entityType: "UNIT", entityId: UNIT, description: "Unit created", isDeleted: false, timestamp: new Date("2026-01-01T00:00:00Z") });
  h.db.seed("outboundMessage", { companyId: C, channel: "SMS", to: "+252610000001", body: "levy reminder: $40.00 is overdue for Hodan Towers Owners", status: "SENT", relatedType: "ASSOC_ASSOCIATION", relatedId: ASSOCIATION, createdAt: new Date("2026-03-02T00:00:00Z") });
  h.db.seed("outboundMessage", { companyId: C, channel: "SMS", to: "+252610000002", body: "rent reminder", status: "SENT", relatedType: "INVOICE", createdAt: new Date("2026-03-01T00:00:00Z") });
  h.db.seed("smsMessage", { companyId: C, toPhone: "+252610000001", body: "levy reminder: $40.00 is overdue for Hodan Towers Owners", senderId: "S", status: "SENT", createdById: ADMIN.id, relatedEntityType: "ASSOC_ASSOCIATION", createdAt: new Date("2026-03-02T00:00:00Z") });
  h.db.seed("smsMessage", { companyId: C, toPhone: "+252610000002", body: "rent reminder", senderId: "S", status: "SENT", createdById: ADMIN.id, createdAt: new Date("2026-03-01T00:00:00Z") });
  h.touched.clear();
});
afterEach(() => {
  if (savedEnv === undefined) delete process.env.ENABLED_MODULES;
  else process.env.ENABLED_MODULES = savedEnv;
});

function entitle(capability: string, status: string) {
  h.db.seed("entitlement", { companyId: C, capability, status, source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
}
function grant(user: { id: string }, capability: string, granted: boolean) {
  h.db.seed("userModuleAccess", { companyId: C, userId: user.id, capability, granted, changedByUserId: ADMIN.id, reason: null });
}

function call(method: string, path: string, user: object = ADMIN, body?: unknown): Promise<{ status: number; body: Record<string, any> }> {
  const url = new URL(`${base}${path}`);
  const payload = body === undefined ? (method === "GET" ? undefined : "{}") : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      { method, headers: { "content-type": "application/json", "x-test-user": JSON.stringify(user), ...(payload ? { "content-length": Buffer.byteLength(payload) } : {}) } },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = text ? JSON.parse(text) : {};
          } catch {
            parsed = { raw: text };
          }
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      },
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const PARAMS = { unitId: UNIT, associationId: ASSOCIATION, accountId: BANK };
const ownerOf = (r: ListedRoute) => switchedRouters.find((s) => r.routers.includes(s.router as never));
const switchedRoutes = () => allRoutes.filter((r) => ownerOf(r));
const handoverRoutes = () => allRoutes.filter((r) => r.routers.includes(handoverRouter as never));
const touchedModels = (module: "assoc" | "sales") => [...h.touched].filter((d) => MODELS[module].has(d));

// --------------------------------------------------------------------------- enumeration

// The two static scans read every source file; under a full-suite load that takes longer than vitest's 5 s default.
describe("the enumeration: every route, report and export that touches an assoc or sales model", { timeout: 120_000 }, () => {
  /*
   * THE SCAN IGNORES COMMENTS (18 November 2026), and it did not until it had trapped two people in
   * one afternoon.
   *
   * It tests whole file text, so a file that merely MENTIONS an assoc path in prose counted as
   * importing it. First a validation file that really did import `QUOTA_BASES` was caught - correctly -
   * and then the comment written to explain the removal was caught too, for quoting the import it had
   * just deleted. The cure recorded in that file became "do not write the path down", which is a trap
   * for the next person who tries to explain this, and it left a deliberately broken sentence behind.
   *
   * Comments are stripped before the test rather than the pattern being anchored on `^\s*import`,
   * because an import may span lines - `import {`, then the names, then `} from "@/business/assoc/x"` -
   * and that `from` does not begin its line. Anchoring would have let a real importer hide, which is
   * the one thing a guard must never begin doing while looking stricter.
   */
  const withoutComments = (text: string) =>
    text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

  it("only the switched route files, the handover and the Unit's history import assoc or sales code (static scan of src)", () => {
    const importers = new Set<string>();
    for (const f of readSourceFiles()) {
      if (/^src\/business\/(assoc|sales)\//.test(f.path)) continue;
      if (/^src\/controller\/admin\/(assoc|association|sales)\//.test(f.path)) continue;
      if (/from\s+["'](@\/business\/(assoc|sales)\/|@\/controller\/admin\/(assoc|association|sales)\/)/.test(withoutComments(f.text))) importers.add(f.path);
    }
    // src/services/books/association-accounts.ts is called BY assoc (it imports none); src/business/core/unit-handover.ts
    // imports only a sales TYPE; everything else is a route file gated below.
    expect([...importers].sort()).toEqual([
      // The composition root of the ports registers Association Management's and Sales' answers to "what still names
      // this Company?" (src/platform/ports/company-records.ts). A count serves no route and no Module's records:
      // it is asked by the platform's Company delete, which refuses while any remain, whether the Module is on or off.
      "src/routes/books-module-ports.ts",
      // #110 (P2-12): the composition root of the NestJS routes registers the assoc and sales door modules, each behind
      // the same requireModule switch the Express router held (asserted by src/gateway/business-doors-handover.test.ts).
      // Since F3 (#202) that root is split one binder per area, so the importers are the two binders that register
      // them: the doors, and #194's sales title chain (asserted by src/gateway/sales-title-handover.test.ts).
      // ADR-060: the building page's "Businesses" read is handed the assoc and sales period readers there (it was
      // BuildingBusinesses.Routes.ts); the read answers a business at use none with no periods and never calls its reader.
      // ADR-060: and the association routes' own, each behind the switch (the route table below reads it off the real binder).
      "src/routes/nest/binders/associations.ts",
      "src/routes/nest/binders/building-businesses.ts",
      "src/routes/nest/binders/business-doors.ts",
      "src/routes/nest/binders/sales-title.ts",
      // ADR-060: the listings, the deals and the holds, each behind the switch (listed and asked below, as the binder binds them).
      "src/routes/nest/binders/sales.ts",
      "src/routes/unit-handover-ports.ts",
    ]);
  });

  it("no report, export or other file outside assoc and sales names an assoc or sales model delegate", () => {
    const names = [...MODELS.assoc, ...MODELS.sales];
    const hits: string[] = [];
    for (const f of readSourceFiles()) {
      if (/^src\/business\/(assoc|sales)\//.test(f.path) || /^src\/controller\/admin\/(assoc|association|sales)\//.test(f.path)) continue;
      for (const n of names) if (new RegExp(`\\.${n}\\.(find|count|aggregate|groupBy|create|update|upsert|delete)`).test(f.text)) hits.push(`${f.path} ${n}`);
    }
    expect(hits).toEqual([]);
  });

  const timesAsked = (path: string) => {
    if (path.startsWith("/assoc/")) return 1; // the budgets, runs, levies, exclusions and notices
    if (/^\/associations\/:associationId\/(owners\/|statement$|reconciliations(\/|$))/.test(path)) return 1;
    return /^\/associations\/:associationId\/(levy-payments|arrears)(\/|$)/.test(path) ? 3 : 2;
  };

  it("lists every assoc and sales route from the real router, each behind its own Module's gate (54 routes)", () => {
    const listed = switchedRoutes();
    const table = listed.map((r) => `${ownerOf(r)!.module} ${r.method} ${r.path}`);
    console.info(`[module-switch proof] switched routes (${table.length}):\n  ${table.join("\n  ")}`);
    for (const r of listed) {
      const gates = r.chain.flatMap((fn) => ((fn as { moduleGate?: unknown }).moduleGate ? [(fn as { moduleGate: unknown }).moduleGate] : []));
      const module = ownerOf(r)!.module;
      // /sales/deals and /sales/title ask it twice: the switch of /sales, then their own (src/routes/nest/binders/sales.ts).
      if (module === "sales") expect(gates, `${r.method} ${r.path}`).toEqual(/^\/sales\/(deals|title)(\/|$)/.test(r.path) ? [[module], [module]] : [[module]]);
      // An association route asks the switch as often as its Express mounts did: one time for each router it passed.
      else expect(gates, `${r.method} ${r.path}`).toEqual(Array.from({ length: timesAsked(r.path) }, () => ["assoc"]));
    }
    // Every route each switched file defines is mounted (nothing in those files is unreachable or unlisted).
    for (const s of switchedRouters) expect(listed.filter((r) => ownerOf(r) === s).length, s.file).toBe(listRoutes(s.router as never).length);
    // 50 on SW's branch; AS (levy exclusions, reopenings, printables, reconciliation) and SA (deposit correction, holds) added 7 (integration);
    // brief 11 S11 added 2: the budget cancellation (R7-AS-6) and the association statement (R7-AS-1), both assoc.
    // Brief 16 SA added 6, all sales and all in Sales.Routes.ts: the building's periods, attach, update and end, and the building-level title chain and its evidence.
    // brief 16 AA added 7: the association's building-level attachment (2 reads, the tick, its amendment, shared parts, committee, end).
    // #110 (P2-12) moved 8 to NestJS, each behind the same Module switch in ported-routes.ts: assoc's periods read, amendment,
    // shared parts and committee; sales' periods read, end, building title chain and its evidence.
    // #194 (P2-15) moved 11 to NestJS, each behind the same switch in ported-routes.ts: sales' inventory periods read, attach and
    // detach (Sales.Routes.ts), and the title rules, a Unit's chain (read and create), a chain (read and PATCH), its owners,
    // evidence and completeness (Title.Routes.ts).
    // ADR-060 moved the other 24 of sales to NestJS. They are counted here still: listed from the binder that serves them.
    expect(listed.length).toBe(54) /* 65 until #194; 73 until #110; 72 until 18 November 2026, when item C added POST /admin/associations/quota-preview. Checked before the number moved: Association.Routes.ts line 25 is router.use(requireModule("assoc")) and the route is declared after it, so it is behind the gate like every other one counted here. */;
  });

  it("the handover is gated on its source and target from the request; the Unit's history is not gated (ADR-012)", () => {
    const [handover] = handoverRoutes();
    expect(`${handover.method} ${handover.path}`).toBe("POST /units/:unitId/handover");
    expect(handover.chain.map((fn) => (fn as { moduleGate?: unknown }).moduleGate).filter(Boolean)).toEqual(["from-request"]);
    const history = allRoutes.filter((r) => r.routers.includes(historyRouter as never));
    expect(history.map((r) => `${r.method} ${r.path}`)).toEqual(["GET /units/:unitId/history"]);
    expect(history[0].chain.some((fn) => (fn as { moduleGate?: unknown }).moduleGate)).toBe(false);
  });

  /*
   * The same on the binding that ships (ADR-060, #319). The history router above is this file's own, so it cannot show a
   * gate added to the real one; and pm's write gate lets every GET pass, so no request can show it either. This runs
   * the real binder and reads the guards it puts in front of each route it binds, in both directions.
   */
  it("the routes #319 moved: the real binder gates pm's on both mounts, and never history, buildings, ownerships or the owner login", async () => {
    const { propertyBinder } = await import("@/routes/nest/binders/property");
    type Guards = readonly { moduleGate?: unknown; pmWriteGate?: string }[];
    const mountGuards: Guards = [];
    const bound: Record<string, string[]> = {};
    propertyBinder.bind({
      adminChain: mountGuards,
      managerChain: mountGuards,
      chains: { admin: mountGuards, manager: mountGuards },
      legacyChain: (guards: Guards) => guards,
      gateway: { use: () => undefined },
      consumer: {
        apply: (guards: Guards) => ({
          forRoutes: (...routes: { path: string; method: number }[]) => {
            for (const r of routes) (bound[`${RequestMethod[r.method]} /${r.path.replace(/^api\/v1\//, "")}`] ??= []).push(...guards.flatMap((g) => (g.moduleGate ? [g.pmWriteGate ?? String(g.moduleGate)] : [])));
          },
        }),
      },
    } as never);
    const ungated = Object.keys(bound).filter((r) => bound[r].length === 0);
    expect(ungated.filter((r) => r.includes(" /admin/")).sort()).toEqual([
      "GET /admin/branches",
      "GET /admin/branches/:branchId",
      "GET /admin/branches/:branchId/report",
      "GET /admin/branches/:branchId/reports",
      "GET /admin/branches/:branchId/reports/summary",
      "GET /admin/buildings",
      "GET /admin/buildings/:buildingId",
      "GET /admin/buildings/:buildingId/businesses",
      "GET /admin/buildings/:buildingId/location",
      "GET /admin/buildings/:buildingId/report",
      "GET /admin/units/:unitId/history",
      "GET /admin/units/:unitId/ownerships",
      "POST /admin/persons/:personId/owner-login",
    ]);
    expect(ungated.filter((r) => r.includes(" /manager/")).sort()).toEqual([
      "GET /manager/buildings",
      "GET /manager/buildings/:buildingId",
      "GET /manager/buildings/:buildingId/businesses",
      "GET /manager/buildings/:buildingId/location",
      "GET /manager/buildings/:buildingId/report",
      "GET /manager/units/:unitId/ownerships",
    ]);
    // Each gated route carries one gate, made for the mount it is under, on the admin mount and the manager's.
    for (const [route, gates] of Object.entries(bound).filter(([, g]) => g.length > 0)) {
      expect(gates, route).toHaveLength(1);
      expect(["/admin", "/manager"].some((mount) => route.split(" ")[1].startsWith(`${mount}${gates[0]}`)), `${route} behind ${gates[0]}`).toBe(true);
    }
    // A manager's route has the gate of the administrator's.
    for (const route of Object.keys(bound).filter((r) => r.includes(" /manager/"))) expect(bound[route], route).toEqual(bound[route.replace(" /manager/", " /admin/")]);
    // 39 since 25 December 2026: GET /manager/buildings/:buildingId/businesses joined the 38 of #319.
    expect(Object.keys(bound)).toHaveLength(39);
  });

  /*
   * THIS ASSERTION USED TO SAY THE OPPOSITE, and its going red was the point.
   *
   * Until 16 November 2026, 20:30 it read "no other admin route carries a module gate: PM's routes
   * have the same chain as before", and it was true because ADR-027 kept pm unswitched. That evening
   * the owner bought the write gate - "Buy it. My 16 hours was a number I made up before anyone had
   * counted" - so PM's write routes now carry one, and this pin had to break before anything was
   * believed. It is rewritten rather than deleted, because what it guards is still needed: no route
   * outside assoc, sales, the handover and Property Management's own mounts may carry a gate at all.
   *
   * The gate pm carries is the one-layer write gate, not `requireModule`. The two are deliberately
   * different things (src/platform/access/pm-write-gate.ts), and the shape of the tag says so:
   * a four-layer gate tags `moduleGate: ["assoc"]`, pm's tags `moduleGate: ["pm"]` AND carries the
   * mount it guards in `pmWriteGate`.
   */
  it("outside assoc, sales and the handover, only Property Management's own mounts carry a gate", () => {
    const others = allRoutes.filter((r) => !ownerOf(r) && !r.routers.includes(handoverRouter as never));
    const gated = others.filter((r) => r.chain.some((fn) => (fn as { moduleGate?: unknown }).moduleGate));
    // Every one of them is pm's write gate, and every one of them is mounted where it applies.
    for (const r of gated) {
      const tags = r.chain.flatMap((fn) => ((fn as { moduleGate?: unknown }).moduleGate ? [(fn as { moduleGate: unknown }).moduleGate] : []));
      expect(tags, `${r.method} ${r.path}`).toEqual([["pm"]]);
      const mount = r.chain.flatMap((fn) => (typeof (fn as { pmWriteGate?: string }).pmWriteGate === "string" ? [(fn as { pmWriteGate: string }).pmWriteGate] : []));
      expect(mount.length, `${r.method} ${r.path} should carry exactly one pm gate`).toBe(1);
      expect(r.path === mount[0] || r.path.startsWith(`${mount[0]}/`), `${r.method} ${r.path} is gated by a gate mounted at ${mount[0]}`).toBe(true);
    }
    console.info(`[pm write gate] ${gated.length} routes carry it, across ${new Set(gated.flatMap((r) => r.chain.flatMap((fn) => (typeof (fn as { pmWriteGate?: string }).pmWriteGate === "string" ? [(fn as { pmWriteGate: string }).pmWriteGate] : [])))).size} mounts`);
    // ADR-060: the last routes that carried it here, the saves of /leases, are NestJS's now, so no Express admin route
    // outside assoc, sales and the handover carries a gate at all; one that comes back fails here, gated or not. The gate
    // in front of the moved routes is checked on the binders above and by the save-route groups on a real PostgreSQL.
    expect(gated.map((r) => `${r.method} ${r.path}`)).toEqual([]);
    expect(onExpress.map((r) => `${r.method} ${r.path}`)).toEqual([]);
    // The Company admin's layer-2 API is ungated by design: it must work while a Module is off, to see why.
    expect(allRoutes.filter((r) => r.routers.includes(moduleAccessRouter as never)).map((r) => `${r.method} ${r.path}`)).toEqual(["GET /module-access", "PUT /module-access/users/:userId/:capability"]);
  });
});

// --------------------------------------------------------------------------- layer 1: Current Use none

describe("layer 1: Current Use none (never entitled, suspended, archived) reaches nothing", () => {
  for (const status of [null, "suspended", "archived"] as const) {
    it(`every assoc and sales route answers 403 MODULE_DISABLED and touches no assoc or sales model (${status ?? "no Entitlement"})`, async () => {
      if (status) {
        entitle("assoc", status);
        entitle("sales", status);
      }
      for (const r of switchedRoutes()) {
        h.touched.clear();
        const res = await call(r.method, fillPath(r.path, PARAMS));
        expect([res.status, res.body.code, res.body.layer], `${r.method} ${r.path}`).toEqual([403, "MODULE_DISABLED", 1]);
        expect(touchedModels("assoc"), `${r.method} ${r.path}`).toEqual([]);
        expect(touchedModels("sales"), `${r.method} ${r.path}`).toEqual([]);
        expect(JSON.stringify(res.body)).not.toMatch(/Hodan Towers/);
      }
    });
  }

  it("only the assoc routes refuse when only assoc is off", async () => {
    entitle("sales", "active");
    for (const r of switchedRoutes()) {
      const res = await call(r.method, fillPath(r.path, PARAMS));
      if (ownerOf(r)!.module === "assoc") expect(res.body.code, `${r.method} ${r.path}`).toBe("MODULE_DISABLED");
      else expect(res.body.code === "MODULE_DISABLED", `${r.method} ${r.path}`).toBe(false);
    }
  });

  it("the handover refuses on its source (sales) and on an assoc target", async () => {
    const path = fillPath("/units/:unitId/handover", PARAMS);
    expect((await call("POST", path, ADMIN, { to: "pm" })).body).toMatchObject({ code: "MODULE_DISABLED", module: "sales" });
    entitle("sales", "active");
    expect((await call("POST", path, ADMIN, { to: "assoc" })).body).toMatchObject({ code: "MODULE_DISABLED", module: "assoc" });
    expect(touchedModels("assoc")).toEqual([]);
    // pm is not switched: a handover to pm needs sales only, and goes on to the handler's own validation.
    expect((await call("POST", path, ADMIN, { to: "pm" })).status).toBe(400);
  });

  it("the Unit's history still shows the assoc-written event (ADR-012: Unit History is exempt)", async () => {
    const res = await call("GET", fillPath("/units/:unitId/history", PARAMS));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toMatch(/assoc/);
  });

  it("layer 0 too: with the Module not released on the deployment, an active Entitlement still refuses", async () => {
    entitle("assoc", "active");
    process.env.ENABLED_MODULES = "sales";
    const res = await call("GET", "/associations");
    expect([res.status, res.body.code]).toEqual([403, "MODULE_DISABLED"]);
  });
});

// --------------------------------------------------------------------------- the surfaces teams forget

describe("the surfaces teams forget: books by id, reports, the audit log, the message logs", () => {
  const surfaces = async () => ({
    account: (await call("GET", `/financial/accounts/${BANK}`)).status,
    statement: (await call("GET", `/reports/account-statement?accountId=${BANK}`)).status,
    ledgerHistory: (await call("GET", `/accounting/ledger-accounts/${BANK_LEDGER}/history`)).body.success,
    journalEntry: (await call("GET", `/accounting/journal-entries/${ENTRY}`)).body.success,
    audit: JSON.stringify((await call("GET", "/audit-logs")).body).includes("Hodan Towers"),
    auditStats: JSON.stringify((await call("GET", "/audit-logs/stats")).body).includes("ASSOCIATION"),
    messages: JSON.stringify((await call("GET", "/messages")).body).includes("Hodan Towers"),
    sms: JSON.stringify((await call("GET", "/sms/messages")).body).includes("Hodan Towers"),
  });

  it("with assoc none, none of them shows association data, and PM's own rows still show", async () => {
    entitle("assoc", "suspended");
    expect(await surfaces()).toEqual({ account: 404, statement: 404, ledgerHistory: false, journalEntry: false, audit: false, auditStats: false, messages: false, sms: false });
    // PM's rows are untouched by the filter.
    expect(JSON.stringify((await call("GET", "/audit-logs")).body)).toMatch(/Unit created/);
    expect(JSON.stringify((await call("GET", "/messages")).body)).toMatch(/rent reminder/);
    expect(JSON.stringify((await call("GET", "/sms/messages")).body)).toMatch(/rent reminder/);
  });

  it("with assoc ON, every surface shows its data again, and its Book can be written", async () => {
    // This case used to turn on the withdrawn read_only half-state and prove that the data stayed
    // VISIBLE while writes were refused. With two states (the owner, PLATFORM.md section 4) the
    // same surfaces answer the same way when the module is simply on.
    entitle("assoc", "active");
    expect(await surfaces()).toEqual({ account: 200, statement: 200, ledgerHistory: true, journalEntry: true, audit: true, auditStats: true, messages: true, sms: true });
  });

  it("a row still holding the withdrawn read_only state is treated as ON, so nothing disappeared", async () => {
    entitle("assoc", "read_only");
    expect(await surfaces()).toEqual({ account: 200, statement: 200, ledgerHistory: true, journalEntry: true, audit: true, auditStats: true, messages: true, sms: true });
  });

  it("AS's R6-E-1 (R7-SW-f): the Cash & Bank LIST leaves out the association's bank account (filtered on bookRef)", async () => {
    // SW left this as a tripwire (expected true) until AS's bookRef filter landed; the integration pass inverted it.
    entitle("assoc", "suspended");
    expect(JSON.stringify((await call("GET", "/financial/accounts")).body).includes("Hodan Towers OA bank")).toBe(false);
  });
});

// --------------------------------------------------------------------------- off means gone

/*
 * This block proved the opposite thing until 16 November 2026: that a company in the read_only
 * half-state could GET every route of a module and was refused only on writes, with MODULE_READ_ONLY.
 * The owner withdrew that state - "two states only, as far as a company is concerned: On and Off.
 * Off means invisible" - so the same sweep now proves that OFF refuses the GETs too, and that no
 * model of the module is touched by any of it.
 */
describe("layer 1, off: every route refused, reads included, and no model touched", () => {
  for (const module of ["assoc", "sales"] as const) {
    it(`${module}: every route - GET included - answers MODULE_DISABLED and touches no ${module} model`, async () => {
      entitle(module, "suspended");
      for (const r of switchedRoutes().filter((x) => ownerOf(x)!.module === module)) {
        h.touched.clear();
        const res = await call(r.method, fillPath(r.path, PARAMS));
        expect([res.status, res.body.code], `${r.method} ${r.path}`).toEqual([403, "MODULE_DISABLED"]);
        expect(touchedModels(module), `${r.method} ${r.path}`).toEqual([]);
      }
    });
  }

  it("the handover to an assoc target that is switched off is refused, and says which module", async () => {
    entitle("sales", "active");
    entitle("assoc", "suspended");
    expect((await call("POST", fillPath("/units/:unitId/handover", PARAMS), ADMIN, { to: "assoc" })).body).toMatchObject({ code: "MODULE_DISABLED", module: "assoc" });
  });

  it("nothing in the system can answer MODULE_READ_ONLY any more: the state that produced it is gone", async () => {
    // The code survives in the refusal table so an old client can still be told what it means;
    // nothing reaches it, because there is no status that reads but does not write.
    entitle("assoc", "read_only");
    for (const r of switchedRoutes().filter((x) => ownerOf(x)!.module === "assoc" && x.method !== "GET").slice(0, 8)) {
      const res = await call(r.method, fillPath(r.path, PARAMS));
      expect(res.body.code, `${r.method} ${r.path}`).not.toBe("MODULE_READ_ONLY");
    }
  });
});

// --------------------------------------------------------------------------- layers 2, 3, 4

describe("layer 2: a user the Company administrator has not let in", () => {
  it("every assoc and sales route answers MODULE_ACCESS_NOT_GRANTED, touching no Module model", async () => {
    entitle("assoc", "active");
    entitle("sales", "active");
    grant(ADMIN, "assoc", false);
    grant(ADMIN, "sales", false);
    for (const r of [...switchedRoutes(), ...handoverRoutes()]) {
      h.touched.clear();
      const res = await call(r.method, fillPath(r.path, PARAMS), ADMIN, r.method === "GET" ? undefined : { to: "assoc" });
      expect([res.status, res.body.code, res.body.layer], `${r.method} ${r.path}`).toEqual([403, "MODULE_ACCESS_NOT_GRANTED", 2]);
      expect([...touchedModels("assoc"), ...touchedModels("sales")]).toEqual([]);
    }
  });

  it("the Company admin API grants and revokes within the Entitlement, and cannot write an Entitlement", async () => {
    entitle("assoc", "active");
    expect((await call("PUT", `/module-access/users/${MANAGER.id}/sales`, ADMIN, { granted: true, reason: "Took over the sales desk" })).body).toMatchObject({ code: "MODULE_DISABLED" });
    expect((await call("PUT", `/module-access/users/${MANAGER.id}/assoc`, ADMIN, { granted: true, reason: "Took over the Association books" })).status).toBe(200);
    grant(ADMIN, "sales", false);
    const view = await call("GET", "/module-access");
    expect(view.body.data.modules.map((m: { capability: string; currentUse: { use: string } }) => [m.capability, m.currentUse.use])).toEqual([["assoc", "full"], ["sales", "none"]]);
    expect(view.body.data.modules[0].changes).toBeUndefined(); // the change log is platform staff's
    // There is no admin route that writes an Entitlement (ADR-027, R7-SW-1).
    for (const [m, p] of [["PUT", "/module-access/entitlements/assoc"], ["POST", "/module-access/assoc"], ["PUT", "/module-access/assoc"]] as const) expect((await call(m, p, ADMIN, { status: "active", reason: "x" })).status).toBe(404);
    expect(h.db.all("entitlement").map((e) => [e.capability, e.status])).toEqual([["assoc", "active"]]);
    expect(h.db.all("entitlementChange")).toEqual([]);
  });
});

describe("layer 3: the role", () => {
  it("a manager let into both Modules is refused by role on every assoc and sales route (INSUFFICIENT_PERMISSIONS)", async () => {
    entitle("assoc", "active");
    entitle("sales", "active");
    grant(MANAGER, "assoc", true);
    grant(MANAGER, "sales", true);
    for (const r of switchedRoutes()) {
      h.touched.clear();
      const res = await call(r.method, fillPath(r.path, PARAMS), MANAGER);
      // On the admin router `authorize(ADMIN)` answers first, with the same code the gate's layer 3 uses.
      expect([res.status, res.body.code], `${r.method} ${r.path}`).toEqual([403, "INSUFFICIENT_PERMISSIONS"]);
      expect([...touchedModels("assoc"), ...touchedModels("sales")]).toEqual([]);
    }
  });
});

describe("layer 4: record scope", () => {
  it("another Company's records do not appear: 404, and none of their data in the answer", async () => {
    entitle("assoc", "active");
    entitle("sales", "active");
    const theirs = h.db.seed("association", { companyId: OTHER, name: "Their Owners", isDeleted: false });
    const res = await call("GET", `/associations/${theirs.id}`);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toMatch(/Their Owners/);
    for (const p of ["/sales/deals/665f00000000000000000d01", "/sales/listings/665f00000000000000000d02", "/sales/title/chains/665f00000000000000000d03", "/sales/title/holds/665f00000000000000000d04"]) {
      expect((await call("GET", p)).status, p).toBe(404);
    }
  });

  it("platform supplies the refusal type and code a Module's service raises (RECORD_NOT_IN_SCOPE, 404, layer 4)", () => {
    const record = { associationId: "A2" };
    expect(() => requireInScope(record, (r) => r.associationId === "A1", "assoc")).toThrow(RecordNotInScope);
    expect(requireInScope(record, (r) => r.associationId === "A2", "assoc")).toBe(record);
    const err = new RecordNotInScope("assoc");
    expect([err.statusCode, err.layer]).toEqual([404, 4]);
    expect(accessRefusalBody(err)).toEqual({ success: false, error: "Not found.", code: "RECORD_NOT_IN_SCOPE", layer: 4, module: "assoc" });
  });
});
