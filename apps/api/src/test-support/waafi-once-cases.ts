/**
 * WAAFIPAY: CHARGE ONCE, REFUND ONCE, THE RIGHT AMOUNT. The same cases on both engines: waafi-once.race.postgres.test.ts
 * and waafi-once.race.mongo.test.ts each give this module their real client. The app's own handlers run; WaafiPay is a
 * server on 127.0.0.1 (the settings row's api_url) that keeps what it was asked, so "charged twice" is two requests.
 *
 * Ways of making two requests meet:
 *   together  both have made the same read (a key below, `model.method`) before either goes on;
 *   race      (pg-race.ts) side A is held before its transaction commits until side B has met its uncommitted write.
 * And of stopping one: `atRead` can leave a request at a read for ever, as a process that died there would.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createHmac } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import axios from "axios";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { race, record, sideErrors, type Raw } from "./pg-race";

export type WaafiEngine = { name: "postgres" | "mongo"; prisma: PrismaClient; raw: Raw; schema: string };

// ------------------------------------------------------------------ the app's reads, watched
type Hook = (key: string) => Promise<void>;
/** On globalThis: the mocked `@/lib/prisma` loads its own copy of this module after vi.resetModules(). */
const watched = ((globalThis as { __waafiOnce?: { hook: Hook | null; side: AsyncLocalStorage<string>; failAudit?: string | null } }).__waafiOnce ??= { hook: null, side: new AsyncLocalStorage<string>() });

/** The app's audit writer, which fails for one action while a case asks it to (as a database that refuses the write). */
export function auditMayFail<F extends (data: { action: string }, ...rest: never[]) => Promise<unknown>>(write: F): F {
  return (async (data: { action: string }, ...rest: never[]) => {
    if (watched.failAudit && data.action === watched.failAudit) throw new Error(`the audit entry ${data.action} could not be written`);
    return write(data, ...rest);
  }) as F;
}
type Fields = Record<string | symbol, unknown>;
const bound = (t: Fields, p: string | symbol) => {
  const v = t[p];
  return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
};
/** The app's client: the hook runs after each find outside a transaction (it has read, and not yet acted), and before each transaction. */
export function watchReads<T extends object>(client: T): T {
  return new Proxy(client as Fields, {
    get: (t, p) => {
      if (p === "$transaction") {
        return async (...a: unknown[]) => {
          await watched.hook?.("$transaction");
          return (t.$transaction as (...x: unknown[]) => unknown).apply(t, a);
        };
      }
      const model = t[p];
      if (typeof p !== "string" || p.startsWith("$") || p.startsWith("_") || !model || typeof model !== "object") return bound(t, p);
      return new Proxy(model as Fields, {
        get: (d, m) =>
          typeof m !== "string" || !m.startsWith("find")
            ? bound(d, m)
            : async (args: unknown) => {
                const out = await (d[m] as (a: unknown) => Promise<unknown>)(args);
                await watched.hook?.(`${p}.${m}`);
                return out;
              },
      });
    },
  }) as T;
}

/** Run both so that each has made its first `key` read before either goes on. */
async function together<T>(key: string, a: () => Promise<T>, b: () => Promise<T>): Promise<[T, T]> {
  const arrived = new Set<string>();
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  watched.hook = async (k) => {
    const side = watched.side.getStore();
    if (k !== key || !side || arrived.has(side)) return;
    arrived.add(side);
    if (arrived.size === 2) open();
    await opened;
  };
  try {
    const out = await Promise.all([watched.side.run("A", a).finally(open), watched.side.run("B", b).finally(open)]);
    expect(arrived.size, `both requests made their ${key} read before either went on`).toBe(2);
    return out;
  } finally {
    watched.hook = null;
  }
}
/** Call `then` once, when the nth `key` read has been made. */
function atRead(key: string, nth: number, then: () => Promise<void>): void {
  let seen = 0;
  watched.hook = async (k) => {
    if (k !== key || ++seen !== nth) return;
    watched.hook = null;
    await then();
  };
}
/** Start `work` and leave it at its nth `key` read for ever. Resolves when it is there. */
const diesAt = (key: string, nth: number, work: () => Promise<unknown>) =>
  new Promise<void>((stopped, ended) => {
    atRead(key, nth, () => {
      stopped();
      return new Promise<void>(() => undefined);
    });
    void work().then(() => ended(new Error(`it finished before its read ${nth} of ${key}`)), ended);
  });

// ------------------------------------------------------------------ WaafiPay
/**
 * unclear: an answer without a state. silent: the request is taken and never answered. cut: the line drops. broken: a
 * gateway's 502. timedout: WaafiPay's own answer that the payer did not approve in time. held: kept until `letGo`, then
 * the line drops.
 */
type Reply = "approved" | "declined" | "waiting" | "unclear" | "silent" | "cut" | "broken" | "timedout" | "held" | "late";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Asked = { service: string; params: Record<string, any> };
const waafi = { url: "", asked: [] as Asked[], replies: {} as Record<string, Reply>, limits: [] as unknown[], impatient: false, letGo: () => undefined as void, held: Promise.resolve() };
const holdNext = () => {
  waafi.held = new Promise<void>((r) => (waafi.letGo = r));
};
const asked = (service: string) => waafi.asked.filter((a) => a.service === service);
function answer(how: Reply, p: Asked["params"]) {
  const referenceId = p.transactionInfo?.referenceId;
  if (how === "timedout") return { responseCode: "5309", errorCode: "E10309", responseMsg: "RCS_TIMEOUT", params: { state: "TIMEOUT", referenceId } };
  if (how === "declined") return { responseCode: "5310", errorCode: "E10205", responseMsg: "RCS_USER_REJECTED", params: { state: "DECLINED", referenceId } };
  const ok = { responseCode: "2001", errorCode: "0", responseMsg: "RCS_SUCCESS" };
  if (how === "waiting") return { ...ok, params: { state: "PENDING", referenceId } };
  if (how === "unclear") return { ...ok, params: {} };
  return { ...ok, params: { state: "APPROVED", referenceId, transactionId: "waafi-tx-1" } };
}

// ------------------------------------------------------------------ the app's handlers
type Handler = (req: never, res: never) => Promise<unknown>;
const HANDLERS = {
  createInvoice: async () => (await import("@/business/pm/invoices/infrastructure/invoice-write-handlers")).createInvoice,
  pay: async () => (await import("@/controller/admin/financial/WaafiPayInvoiceController")).adminPayInvoiceWaafi,
  refund: async () => (await import("@/business/pm/payments/infrastructure/payment-handlers")).refundWaafiPayment,
  callback: async () => (await import("@/controller/public/WaafiPayWebhookController")).waafiPayCallbackWebhook,
  tenantCancel: async () => (await import("@/controller/tenant/TenantInvoiceController")).cancelTenantWaafiPayment,
  tenantPay: async () => (await import("@/controller/tenant/TenantInvoiceController")).payTenantInvoiceWaafi,
  adminCancel: async () => (await import("@/controller/admin/financial/WaafiPayInvoiceController")).adminCancelWaafiPayment,
  status: async () => (await import("@/controller/admin/financial/WaafiPayInvoiceController")).adminGetWaafiPaymentStatus,
  settle: async () => (await import("@/controller/admin/financial/WaafiPayInvoiceController") as Record<string, unknown>).adminSettleWaafiPayment,
  split: async () => (await import("@/controller/admin/accounting/AccountingController")).postFixPaymentSplit,
  platformPay: async () => (await import("@/controller/global/billing/PlatformWaafiPayController")).paySubscriptionWaafi,
  platformCallback: async () => (await import("@/controller/public/PlatformWaafiPayWebhookController")).platformWaafiPayWebhook,
  markPaid: async () => (await import("@/controller/global/billing/MembershipController")).markSubscriptionPaymentPaid,
  platformSettle: async () => (await import("@/controller/global/billing/PlatformWaafiPayController") as Record<string, unknown>).settlePlatformWaafiNotTaken,
  cancelPayment: async () => (await import("@/business/pm/payments/infrastructure/payment-handlers")).cancelPayment,
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = { status: number; body: any };

const day = (m: number, d: number) => new Date(Date.UTC(2025, m - 1, d));
const PHONE = "252615550101";
const SIGNING = "signing-secret-invented";
const PLATFORM_TOKEN = "platform-token-invented";
/** A request to a WaafiPay that never answers is given up by the test after this long. */
const PATIENCE = 8_000;

export function waafiOnceCases(engine: () => WaafiEngine): void {
  const db = () => engine().prisma;
  let n = 0;
  let ids: { company: string; admin: string; manager: string; building: string; unit: string; lease: string; tenant: string; tenantUser: string; otherUser: string; till: string };
  let server: http.Server;
  let token = 0;

  beforeAll(async () => {
    vi.stubEnv("SMS_CREDENTIALS_KEY", "invented-key-for-tests");
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const { serviceName, serviceParams } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        waafi.asked.push({ service: serviceName, params: serviceParams });
        const how = waafi.replies[serviceName] ?? "approved";
        if (how === "silent") return;
        if (how === "cut") return void req.socket.destroy();
        if (how === "broken") return void res.writeHead(502).end("<h1>Bad gateway</h1>");
        if (how === "held") return void waafi.held.then(() => req.socket.destroy());
        if (how === "late") return void waafi.held.then(() => res.setHeader("content-type", "application/json").end(JSON.stringify(answer("approved", serviceParams))));
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(answer(how, serviceParams)));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    waafi.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/asm`;
    // The real client, with its limit noted; a case that waits for the limit shortens it, and one with none stays without.
    axios.interceptors.request.use((c) => {
      waafi.limits.push(c.timeout);
      if (waafi.impatient && c.timeout) c.timeout = 250;
      return c;
    });
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    // Loaded beforehand, so that a side of a race spends its time in the database.
    for (const load of Object.values(HANDLERS)) await load();
  }, 180_000);
  afterAll(async () => {
    axios.interceptors.request.clear();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  beforeEach(async () => {
    watched.hook = null;
    watched.failAudit = null;
    // WaafiPay's transaction numbers are unique across every company: each case's settlement has its own.
    TAKEN.waafiTransactionId = `waafi-portal-${process.pid}-${n + 1}`;
    Object.assign(waafi, { asked: [], replies: {}, limits: [], impatient: false });
    holdNext();
    const tag = `${process.pid}.${++n}`;
    const p = db();
    const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
    const company = await aCompany("Once Homes (invented)");
    const user = async (name: string, role: string) => (await p.user.create({ data: { name, email: `${name.replace(" ", ".")}.${tag}@example.test`, password: "not-a-login", role, companyId: company } as never })).id;
    const admin = await user("Once Admin", "ADMIN");
    const tenantUser = await user("Once Tenant", "TENANT");
    const otherUser = await user("Other Tenant", "TENANT");
    const manager = await user("Once Manager", "MANAGER");
    const building = (await p.building.create({ data: { companyId: company, name: "Once Heights" } })).id;
    const tenant = (await p.tenant.create({ data: { companyId: company, displayName: "Once Tenant", userId: tenantUser } })).id;
    await p.tenant.create({ data: { companyId: company, displayName: "Other Tenant", userId: otherUser } });
    await p.booksSettings.create({ data: { companyId: company, booksStartDate: day(1, 1) } });
    await (await import("@/services/books/books.service")).ensureChartOfAccounts(p as never, company);
    const till = (await p.account.create({ data: { companyId: company, name: "EVC", type: "MOBILE_MONEY", balance: 0, bookRef: null } })).id;
    await p.paymentMethod.create({ data: { companyId: company, name: "WaafiPay" } });
    await (await import("@/utils/company-settings")).getOrCreateCompanySettings(company);
    const numbers = await import("@/services/financial/account-ledger.service");
    await numbers.generateInvoiceNumber(company);
    await numbers.generateReceiptNumber(company);
    const unit = (await p.unit.create({ data: { companyId: company, buildingId: building, unitNumber: "101", floorNumber: 1 } })).id;
    const lease = (await p.lease.create({ data: { companyId: company, unitId: unit, status: "ACTIVE", startDate: day(1, 1), endDate: null, rentAmount: 380, paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit: 0, currency: "USD" } })).id;
    await p.leaseTenant.create({ data: { leaseId: lease, tenantId: tenant, role: "PRIMARY", isActive: true, ...(engine().name === "postgres" ? { companyId: company } : {}) } as never });
    const secrets = { apiKeyEncrypted: encryptSmsSecret("api-key-invented"), webhookSigningSecretEncrypted: encryptSmsSecret(SIGNING), apiUrl: waafi.url };
    await p.companyWaafiPaySettings.create({ data: { companyId: company, merchantUid: `M-${tag}`, apiUserId: "user", defaultAccountId: till, webhookSecret: `company-token-${tag}`, ...secrets } });
    await p.platformIntegrationSettings.deleteMany({});
    await p.platformIntegrationSettings.create({ data: { waafiEnabled: true, merchantUid: "M-P", apiUserId: "user-p", webhookSecret: PLATFORM_TOKEN, ...secrets } });
    const plan = (await p.subscriptionPlan.create({ data: { name: `Once ${tag}`, monthlyPrice: 49.5, setupPrice: 0, maxBuildings: 5, maxStaffUsers: 5 } })).id;
    const version = (await p.subscriptionPlanVersion.create({ data: { planId: plan, version: 1, monthlyPrice: 49.5, setupPrice: 0, pricePerExtraBuilding: 0, maxBuildings: 5, maxStaffUsers: 5, effectiveFrom: day(1, 1), reason: "first" } })).id;
    const held = (await p.companyMembership.create({ data: { companyId: company, planId: plan, planVersionId: version, startDate: day(1, 1), endDate: day(2, 1) } })).id;
    await p.company.update({ where: { id: company }, data: { currentPlanId: plan, currentMembershipId: held } });
    ids = { company, admin, manager, building, unit, lease, tenant, tenantUser, otherUser, till };
  }, 60_000);

  const aCompany = async (name: string) =>
    (await db().company.create({ data: { name, phone: "+252610000000", email: `once.${process.pid}.${++token}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
  const call = async (handler: keyof typeof HANDLERS, req: Record<string, unknown>): Promise<Answer> => {
    const out: Answer = { status: 200, body: {} };
    const body = (b: unknown) => ((out.body = b), res);
    const res = { status: (s: number) => ((out.status = s), res), json: body, send: body };
    const run = (await HANDLERS[handler]()) as unknown as Handler;
    await run({ user: { id: ids.admin, companyId: ids.company, role: "ADMIN" }, body: {}, params: {}, query: {}, headers: {}, get: () => undefined, method: "POST", ...req } as never, res as never);
    return out;
  };
  const bill = async (amount = 380, month = 3): Promise<string> => {
    const made = await call("createInvoice", {
      body: { tenantId: ids.tenant, unitId: ids.unit, leaseId: ids.lease, includeRent: true, rentAmount: amount, rentPeriod: "MONTHLY", dueDate: `2025-0${month}-05`, periodStartDate: `2025-0${month}-01`, periodEndDate: `2025-0${month}-30`, allowWaafiPay: true },
    });
    expect(made).toMatchObject({ status: 201 });
    return made.body.data.id;
  };
  const pay = (invoiceId: string, amount?: number) => call("pay", { params: { invoiceId }, body: { phone: PHONE, ...(amount ? { amount } : {}) } });
  const refund = (paymentId: string, body: object = {}) => call("refund", { params: { paymentId }, body });
  const paid = async () => {
    const invoiceId = await bill();
    const out = await pay(invoiceId);
    expect(out).toMatchObject({ status: 200, body: { data: { status: "COMPLETED" } } });
    return { invoiceId, paymentId: out.body.data.financialPaymentId as string, referenceId: out.body.data.referenceId as string };
  };
  /** A message from WaafiPay, signed as it signs them, under an event id of its own. */
  const signed = async (event: "authorization" | "refund", referenceId: string, status: string, amount = 380) => {
    const { merchantUid } = await settings();
    const body = { event, merchant_uid: merchantUid, payment: { reference_id: referenceId, transaction_id: "waafi-tx-9", amount, currency: "USD", status } };
    const at = String(Math.floor(Date.now() / 1000));
    const eventId = `event-${process.pid}-${++token}`;
    const rawBody = JSON.stringify(body);
    const signature = createHmac("sha256", SIGNING).update(`${at}.${eventId}.${rawBody}`).digest("hex");
    return call("callback", { body, rawBody, headers: { "x-webhook-timestamp": at, "x-webhook-event-id": eventId, "x-webhook-signature": signature } });
  };

  const settings = () => db().companyWaafiPaySettings.findUniqueOrThrow({ where: { companyId: ids.company } });
  const attempts = (invoiceId: string) => db().waafiPayTransaction.findMany({ where: { invoiceId }, orderBy: { createdAt: "asc" } });
  const payments = () => db().financialPayment.findMany({ where: { companyId: ids.company, isDeleted: false }, select: { amount: true, status: true } });
  const till = async () => (await db().account.findUniqueOrThrow({ where: { id: ids.till } })).balance;
  const cashReturned = async () => (await db().accountTransaction.findMany({ where: { companyId: ids.company, accountId: ids.till, type: "DEBIT" }, select: { amount: true } })).map((r) => r.amount);
  const owes = async (invoiceId: string) => (await db().invoice.findUniqueOrThrow({ where: { id: invoiceId } })).balance;
  // Compared as a multiset: findMany has no order an engine promises, and two alarms raised in the same millisecond tie
  // on createdAt. Sorted, every expectation below reads the same on both engines (a repeated alarm still counts twice).
  const alarms = async () => (await db().postingFailure.findMany({ where: { companyId: ids.company }, select: { operation: true, errorName: true } })).map((a) => `${a.operation} ${a.errorName}`).sort();
  /** Past every limit (WAAFI_STALE_PROCESSING_MS), without waiting for it. */
  const longAgo = (invoiceId: string) => {
    const at = new Date(Date.now() - 20 * 60_000);
    return db().waafiPayTransaction.updateMany({ where: { invoiceId }, data: { createdAt: at, updatedAt: at } });
  };
  const reconcile = async (invoiceId: string) => (await import("@/services/financial/waafi-invoice-payment.service")).reconcileInFlightWaafiTransactions(invoiceId);
  const until = async (ready: () => boolean) => {
    for (const end = Date.now() + PATIENCE; !ready(); ) {
      if (Date.now() > end) throw new Error("waited too long");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  const withinPatience = async (p: Promise<Answer>): Promise<Answer> => {
    let timer!: NodeJS.Timeout;
    const tooLong = new Promise<never>((_r, no) => (timer = setTimeout(() => no(new Error(`the request was still waiting after ${PATIENCE} ms`)), PATIENCE)));
    return Promise.race([p, tooLong]).finally(() => clearTimeout(timer));
  };
  const meet = async (id: string, a: () => Promise<Answer>, b: () => Promise<Answer>): Promise<[Answer, Answer]> => {
    const out = await race(engine().raw, engine().schema, a, b);
    record(`waafi-once-${engine().name}-${id}`, out);
    if (!out.a.ok) throw out.a.thrown;
    if (!out.b.ok) throw out.b.thrown;
    met = out.releasedBecause;
    return [out.a.value, out.b.value];
  };
  let met = "";
  /** After a case's own checks, so that a case that fails says what was left behind first. */
  const metUncommitted = () => expect(met, "the second request met the first one's uncommitted write").toBe("B waits on a lock");

  // Round 2: an outcome that is not known stands in the way of a new attempt on every screen, until WaafiPay's signed
  // message or an administrator settles it.
  const CHECKING = "We are checking this payment with WaafiPay. Do not pay again.";
  const asTenant = () => ({ user: { id: ids.tenantUser, companyId: ids.company, role: "TENANT" } });
  const asManager = () => ({ user: { id: ids.manager, companyId: ids.company, role: "MANAGER" }, managerScope: { companyId: ids.company, buildingIds: [ids.building] } });
  const TAKEN = { outcome: "TAKEN", waafiTransactionId: "waafi-portal-77", reason: "Seen in WaafiPay's portal" };
  const NOT_TAKEN = { outcome: "NOT_TAKEN", reason: "Not in WaafiPay's portal" };
  const RETURNED = { outcome: "RETURNED", waafiTransactionId: "waafi-reversal-5", reason: "Reversal seen in WaafiPay's portal" };
  const NOT_RETURNED = { outcome: "NOT_RETURNED", reason: "No reversal in WaafiPay's portal" };
  const settle = (invoiceId: string, referenceId: string, body: object, who: object = {}) => call("settle", { ...who, params: { invoiceId, referenceId }, body });
  const blockedEverywhere = async (invoiceId: string, referenceId: string) => {
    const refused = { status: 409, body: { success: false, code: "OUTCOME_UNKNOWN", error: expect.stringMatching(/Do not pay again/), data: { referenceId } } };
    expect(await call("pay", { params: { invoiceId }, body: { phone: PHONE } }), "the admin's screen").toMatchObject(refused);
    expect(await call("pay", { ...asManager(), params: { invoiceId }, body: { phone: PHONE } }), "the manager's screen").toMatchObject(refused);
    expect(await call("tenantPay", { ...asTenant(), params: { invoiceId }, body: { phone: PHONE } }), "the tenant's screen").toMatchObject(refused);
    const noCancel = { status: 409, body: { success: false, code: "OUTCOME_UNKNOWN" } };
    expect(await call("tenantCancel", { ...asTenant(), params: { invoiceId, referenceId } }), "the tenant's cancel").toMatchObject(noCancel);
    expect(await call("adminCancel", { params: { invoiceId, referenceId } }), "the admin's cancel").toMatchObject(noCancel);
    expect(await call("adminCancel", { ...asManager(), params: { invoiceId, referenceId } }), "the manager's cancel").toMatchObject(noCancel);
    expect((await attempts(invoiceId)).map((t) => t.status)).toContain("PENDING");
  };

  // ---------------------------------------------------------------- 1. one attempt per Invoice
  describe("one attempt per Invoice", () => {
    it("two payments of one Invoice at once: WaafiPay is asked once, the other request is answered 409", async () => {
      const invoiceId = await bill();
      const out = await together("waafiPayTransaction.findFirst", () => pay(invoiceId), () => pay(invoiceId));
      expect(asked("API_PURCHASE")).toHaveLength(1);
      expect(out.map((o) => o.status).sort()).toEqual([200, 409]);
      const tries = await attempts(invoiceId);
      expect(tries).toHaveLength(1);
      expect(out.find((o) => o.status === 409)!.body).toMatchObject({ success: false, code: "PAYMENT_IN_PROGRESS", data: { referenceId: tries[0].referenceId, amount: 380 } });
      expect(await payments()).toEqual([{ amount: 380, status: "PAID" }]);
      expect([await owes(invoiceId), await till()]).toEqual([0, 380]);
    });
    it("two Invoices at once: both are paid", async () => {
      const one = await bill();
      const two = await bill(100, 4);
      const out = await together("waafiPayTransaction.findFirst", () => pay(one), () => pay(two));
      expect(out.map((o) => o.status)).toEqual([200, 200]);
      expect(await till()).toBe(480);
    });
    it("two Invoices at once, the first kept open while the second is refused again and again: both are paid", async () => {
      const one = await bill();
      const two = await bill(100, 4);
      // Both write the receipt number counter and the till. MongoDB refuses the second writer at once, each time it
      // tries while the first is open: the first is let go only once the second has been refused five times, the
      // attempts every other money transaction makes (withCashAndBankTransaction's default). PostgreSQL makes the
      // second wait on the row: the first is let go as soon as it waits. However slow the machine, the first stays
      // open until then, or until the second ends: never let go by the clock.
      const mongo = engine().name === "mongo";
      const raw = mongo ? ({ $queryRawUnsafe: async () => [{ n: sideErrors("B") >= 5 ? 1 : 0 }] } as unknown as Raw) : engine().raw;
      const started = Date.now();
      const out = await race(raw, engine().schema, () => pay(one), () => pay(two), 40_000);
      record(`waafi-once-${engine().name}-two-invoices-held`, { ...out, ms: Date.now() - started });
      if (!out.a.ok) throw out.a.thrown;
      if (!out.b.ok) throw out.b.thrown;
      expect([out.a.value.status, out.b.value.status]).toEqual([200, 200]);
      expect(out.releasedBecause).toBe("B waits on a lock");
      expect(out.errors.B.length).toBeGreaterThanOrEqual(mongo ? 5 : 1);
      expect(out.errors.B.every((e) => e.code === "P2034")).toBe(true);
      expect(await till()).toBe(480);
    });
    it("paid by another request between the look at the Invoice and the claim: nothing more is asked", async () => {
      const invoiceId = await bill();
      atRead("waafiPayTransaction.findFirst", 1, async () => void expect((await pay(invoiceId)).status).toBe(200));
      const late = await pay(invoiceId);
      expect(asked("API_PURCHASE")).toHaveLength(1);
      expect(late).toMatchObject({ status: 400, body: { code: "NO_BALANCE" } });
      expect([await owes(invoiceId), await till()]).toEqual([0, 380]);
      expect((await attempts(invoiceId)).filter((t) => ["PENDING", "PROCESSING"].includes(t.status))).toEqual([]);
    });
    it("part of it paid between the look and the claim: only what is still owed is asked", async () => {
      const invoiceId = await bill();
      atRead("waafiPayTransaction.findFirst", 1, async () => void expect((await pay(invoiceId, 100)).status).toBe(200));
      expect((await pay(invoiceId)).status).toBe(200);
      expect(asked("API_PURCHASE").map((a) => a.params.transactionInfo.amount)).toEqual([100, 280]);
      expect([await owes(invoiceId), await till()]).toEqual([0, 380]);
    });
    it("a crash between the claim and the call: past every limit it still stands in the way, with one alarm, until an administrator settles it", async () => {
      const invoiceId = await bill();
      // The third read of the settings is the one made to send the request: the claim is already there.
      await diesAt("companyWaafiPaySettings.findUnique", 3, () => pay(invoiceId));
      expect(asked("API_PURCHASE")).toEqual([]);
      const [tx] = await attempts(invoiceId);
      expect(tx).toMatchObject({ status: "PENDING" });
      expect(await pay(invoiceId)).toMatchObject({ status: 409, body: { code: "PAYMENT_IN_PROGRESS" } });
      expect(await alarms()).toEqual([]);
      await longAgo(invoiceId);
      await blockedEverywhere(invoiceId, tx.referenceId);
      expect(await alarms()).toEqual(["WAAFI_APPROVED_NOT_RECORDED OUTCOME_UNKNOWN"]);
      expect(asked("API_PURCHASE")).toEqual([]);
      expect(await settle(invoiceId, tx.referenceId, NOT_TAKEN)).toMatchObject({ status: 200, body: { success: true, data: { status: "FAILED" } } });
      expect((await pay(invoiceId)).status).toBe(200);
      expect(asked("API_PURCHASE")).toHaveLength(1);
      expect((await attempts(invoiceId)).map((t) => t.status)).toEqual(["FAILED", "COMPLETED"]);
      expect(await till()).toBe(380);
    });
    it("WaafiPay's answer and its callback at once: one Payment", async () => {
      const invoiceId = await bill();
      const callback = async () => signed("authorization", (await attempts(invoiceId))[0].referenceId, "APPROVED");
      const [a, b] = await meet("answer-vs-callback", () => pay(invoiceId), callback);
      expect([a.status, b.status, b.body]).toEqual([200, 200, "OK"]);
      expect(await payments()).toEqual([{ amount: 380, status: "PAID" }]);
      expect([await owes(invoiceId), await till()]).toEqual([0, 380]);
      expect((await attempts(invoiceId)).map((t) => t.status)).toEqual(["COMPLETED"]);
    });
    for (const [how, why] of [["silent", "the time limit"], ["cut", "the line drops"], ["broken", "a server error"]] as const) {
      it(`no answer (${why}): the attempt waits, a second is refused as being checked, and the late approval is recorded once`, async () => {
        const invoiceId = await bill();
        waafi.replies.API_PURCHASE = how;
        waafi.impatient = true;
        expect(await withinPatience(pay(invoiceId))).toMatchObject({ status: 200, body: { success: true, data: { status: "PENDING" } } });
        const [tx] = await attempts(invoiceId);
        expect(tx).toMatchObject({ status: "PENDING", completedAt: null });
        expect(await pay(invoiceId)).toMatchObject({ status: 409, body: { code: "OUTCOME_UNKNOWN" } });
        expect(asked("API_PURCHASE")).toHaveLength(1);
        for (let i = 0; i < 2; i++) expect((await signed("authorization", tx.referenceId, "APPROVED")).body).toBe("OK");
        expect(await payments()).toEqual([{ amount: 380, status: "PAID" }]);
        expect(await till()).toBe(380);
      });
    }
    it("past every limit an unanswered attempt is not ended, the alarm is raised once, and the late approval is recorded once", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "silent";
      waafi.impatient = true;
      await withinPatience(pay(invoiceId));
      await longAgo(invoiceId);
      for (let i = 0; i < 2; i++) await reconcile(invoiceId);
      const [tx] = await attempts(invoiceId);
      expect(tx).toMatchObject({ status: "PENDING", responseMsg: CHECKING, completedAt: null });
      expect(await alarms()).toEqual(["WAAFI_APPROVED_NOT_RECORDED OUTCOME_UNKNOWN"]);
      for (let i = 0; i < 2; i++) await signed("authorization", tx.referenceId, "APPROVED");
      expect(await payments()).toEqual([{ amount: 380, status: "PAID" }]);
    });
    it("a request that never reached WaafiPay has failed: the next attempt goes out at once", async () => {
      const invoiceId = await bill();
      const at = (apiUrl: string) => db().companyWaafiPaySettings.update({ where: { companyId: ids.company }, data: { apiUrl } });
      const closed = http.createServer();
      await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
      const { port } = closed.address() as AddressInfo;
      await new Promise((r) => closed.close(r));
      await at(`http://127.0.0.1:${port}/asm`);
      expect(await pay(invoiceId)).toMatchObject({ status: 502, body: { code: "INITIATE_FAILED" } });
      await at(waafi.url);
      expect((await pay(invoiceId)).status).toBe(200);
      expect((await attempts(invoiceId)).map((t) => t.status)).toEqual(["FAILED", "COMPLETED"]);
    });
  });

  // ---------------------------------------------------------------- 2 and 3. one refund per payment, of all of it
  describe("one refund per payment", () => {
    const refundedOnce = async (invoiceId: string) => {
      expect(await payments()).toEqual([{ amount: 380, status: "REFUNDED" }]);
      expect([await owes(invoiceId), await till(), await cashReturned()]).toEqual([380, 0, [380]]);
    };
    const notRefunded = async () => expect([await till(), await cashReturned()]).toEqual([380, []]);
    it("two refunds at once: one reversal is sent, and the cash goes down once", async () => {
      const { invoiceId, paymentId } = await paid();
      const out = await together("waafiPayTransaction.findUnique", () => refund(paymentId), () => refund(paymentId));
      expect(asked("API_REVERSAL")).toHaveLength(1);
      await refundedOnce(invoiceId);
      // The other one is told it is running, or, when it looks after WaafiPay's answer is stored, how it ended.
      const other = out.find((o) => o.status !== 200) ?? out[1];
      expect(out.some((o) => o.status === 200)).toBe(true);
      expect([200, "REFUND_IN_PROGRESS", "ALREADY_REFUNDED"]).toContain(other.status === 200 ? 200 : other.body.code);
      expect(await refund(paymentId)).toMatchObject({ status: 400, body: { code: "ALREADY_REFUNDED" } });
    });
    it("WaafiPay refuses the reversal: the payment stays, and it can be asked again", async () => {
      const { invoiceId, paymentId } = await paid();
      waafi.replies.API_REVERSAL = "declined";
      expect(await refund(paymentId)).toMatchObject({ status: 502, body: { code: "REFUND_FAILED" } });
      await notRefunded();
      waafi.replies.API_REVERSAL = "approved";
      expect((await refund(paymentId)).status).toBe(200);
      expect(asked("API_REVERSAL")).toHaveLength(2);
      await refundedOnce(invoiceId);
    });
    for (const how of ["silent", "cut", "broken", "unclear"] as const) {
      it(`the outcome is unknown (${how}): an alarm, no second reversal, and WaafiPay's own message records it once`, async () => {
        const { invoiceId, paymentId, referenceId } = await paid();
        waafi.replies.API_REVERSAL = how;
        waafi.impatient = true;
        expect(await withinPatience(refund(paymentId))).toMatchObject({ status: 504, body: { code: "REFUND_OUTCOME_UNKNOWN" } });
        expect(await alarms()).toEqual(["WAAFI_APPROVED_NOT_RECORDED REFUND_OUTCOME_UNKNOWN"]);
        waafi.replies.API_REVERSAL = "approved";
        expect(await refund(paymentId)).toMatchObject({ status: 409, body: { code: "REFUND_IN_PROGRESS" } });
        expect(asked("API_REVERSAL")).toHaveLength(1);
        await notRefunded();
        for (let i = 0; i < 2; i++) expect((await signed("refund", referenceId, "APPROVED")).body).toBe("OK");
        await refundedOnce(invoiceId);
      });
    }
    it("the outcome was unknown and WaafiPay then says it was declined: it can be asked again", async () => {
      const { invoiceId, paymentId, referenceId } = await paid();
      waafi.replies.API_REVERSAL = "cut";
      await refund(paymentId);
      await signed("refund", referenceId, "DECLINED");
      waafi.replies.API_REVERSAL = "approved";
      expect((await refund(paymentId)).status).toBe(200);
      await refundedOnce(invoiceId);
    });
    it("returned by WaafiPay and not saved here: an alarm, and asking again records it without a second reversal", async () => {
      const { invoiceId, paymentId } = await paid();
      atRead("$transaction", 1, async () => {
        throw new Error("injected: the database went away");
      });
      expect((await refund(paymentId)).status).toBe(500);
      expect(await alarms()).toEqual(["WAAFI_APPROVED_NOT_RECORDED REFUND_NOT_RECORDED"]);
      expect((await refund(paymentId)).status).toBe(200);
      expect(asked("API_REVERSAL")).toHaveLength(1);
      await refundedOnce(invoiceId);
    });
    it("a crash between the claim and the call: nothing is sent by itself, and the next request is refused and raises the alarm", async () => {
      const { invoiceId, paymentId, referenceId } = await paid();
      // Read once to see that WaafiPay is set up, and once more to send: the claim is already there.
      await diesAt("companyWaafiPaySettings.findUnique", 2, () => refund(paymentId));
      expect(await refund(paymentId)).toMatchObject({ status: 409, body: { code: "REFUND_IN_PROGRESS" } });
      // A reversal may still be waiting for its answer: an older refusal that arrives now does not free it.
      await signed("refund", referenceId, "DECLINED");
      expect((await refund(paymentId)).status).toBe(409);
      expect(await alarms()).toEqual([]);
      await db().waafiPayTransaction.updateMany({ where: { invoiceId }, data: { refundClaimedAt: new Date(Date.now() - 20 * 60_000) } as never });
      expect((await refund(paymentId)).status).toBe(409);
      expect(await alarms()).toEqual(["WAAFI_APPROVED_NOT_RECORDED REFUND_OUTCOME_UNKNOWN"]);
      expect(asked("API_REVERSAL")).toEqual([]);
      await signed("refund", referenceId, "DECLINED");
      expect((await refund(paymentId)).status).toBe(200);
      await refundedOnce(invoiceId);
    });
    it("the reversal's answer and WaafiPay's own message at once: the cash goes down once", async () => {
      const { invoiceId, paymentId, referenceId } = await paid();
      const out = await meet("refund-vs-callback", () => refund(paymentId), () => signed("refund", referenceId, "APPROVED"));
      expect(out.map((o) => o.status)).toEqual([200, 200]);
      await refundedOnce(invoiceId);
      metUncommitted();
    });
    it("part of a payment is refused before anything is sent; the full amount, typed, is not", async () => {
      const { invoiceId, paymentId } = await paid();
      expect(await refund(paymentId, { amount: 100 })).toMatchObject({ status: 400, body: { code: "PARTIAL_REFUND_NOT_SUPPORTED", error: expect.stringMatching(/whole payment/) } });
      expect(asked("API_REVERSAL")).toEqual([]);
      await notRefunded();
      expect((await refund(paymentId, { amount: 380 })).status).toBe(200);
      await refundedOnce(invoiceId);
    });

    /**
     * The reversal waits; meanwhile WaafiPay's signed message says 200 of the 380 came back, and it is kept, not
     * recorded (as keepReturnedAnswer keeps it when the books refuse it); then the reversal's line drops.
     */
    const returnedWhileWaiting = async () => {
      const { invoiceId, paymentId } = await paid();
      waafi.replies.API_REVERSAL = "held";
      const pending = refund(paymentId);
      while (asked("API_REVERSAL").length === 0) await new Promise((r) => setTimeout(r, 10));
      const row = await db().waafiPayTransaction.findFirstOrThrow({ where: { invoiceId } });
      const returned = { responseCode: "2001", responseMsg: "Refund approved", params: { referenceId: row.referenceId, state: "APPROVED", transactionId: "waafi-tx-9" }, returnedAmount: 200 };
      await db().waafiPayTransaction.update({ where: { id: row.id }, data: { refundClaimedAt: new Date(), rawResponse: { ...(row.rawResponse as object), refund: returned } } });
      waafi.letGo();
      expect(await withinPatience(pending)).toMatchObject({ status: 504, body: { code: "REFUND_OUTCOME_UNKNOWN" } });
      return { invoiceId, paymentId, referenceId: row.referenceId };
    };
    const storedRefund = async (invoiceId: string) =>
      ((await db().waafiPayTransaction.findFirstOrThrow({ where: { invoiceId } })).rawResponse as { refund?: object } | null)?.refund;

    it("WaafiPay's message says the money came back while the reversal waits: its answer is kept, and asking again records what it returned", async () => {
      const { invoiceId, paymentId } = await returnedWhileWaiting();
      expect(await storedRefund(invoiceId)).toMatchObject({ responseCode: "2001", returnedAmount: 200 });
      expect((await refund(paymentId)).status).toBe(200);
      expect(asked("API_REVERSAL")).toHaveLength(1);
      expect([await payments(), await cashReturned()]).toEqual([[{ amount: 380, status: "REFUNDED" }], [200]]);
    });
    it("the same, settled by an administrator as returned: the 200 WaafiPay named is recorded, never the full 380", async () => {
      const { invoiceId, paymentId, referenceId } = await returnedWhileWaiting();
      // Nothing waits for WaafiPay's answer any more: it is stored, and asking again records it.
      expect(await settle(invoiceId, referenceId, RETURNED)).toMatchObject({ status: 409, body: { code: "NOT_UNKNOWN" } });
      expect((await refund(paymentId)).status).toBe(200);
      expect(await cashReturned()).toEqual([200]);
    });
  });

  // ---------------------------------------------------------------- 4. the platform's own payments
  describe("a platform payment is paid once", () => {
    type Message = { responseCode: string; responseMsg?: string; params: object };
    const APPROVED = { responseCode: "2001", responseMsg: "RCS_SUCCESS", params: { state: "APPROVED", txAmount: "49.50", currency: "USD" } };
    const owed = async () => {
      const referenceId = `plat_${process.pid}_${++token}`;
      const payment = await db().platformPayment.create({ data: { companyId: ids.company, type: "SUBSCRIPTION", amount: 49.5, method: "WAAFIPAY", referenceId, status: "PENDING" } });
      await db().platformWaafiPayTransaction.create({ data: { referenceId, amount: 49.5, phone: PHONE, companyId: ids.company, paymentId: payment.id, status: "PROCESSING" } });
      return { paymentId: payment.id, referenceId };
    };
    const tell = (referenceId: string, body: Message = APPROVED) => call("platformCallback", { query: { token: PLATFORM_TOKEN }, body: { ...body, params: { ...body.params, referenceId } } });
    const mark = (paymentId: string, id = ids.company) => call("markPaid", { params: { id, paymentId } });
    /** The Company was given one membership before the case. */
    const added = async () => (await db().companyMembership.count({ where: { companyId: ids.company } })) - 1;
    const status = async (paymentId: string) => (await db().platformPayment.findUniqueOrThrow({ where: { id: paymentId } })).status;

    const pairs: Array<[string, (p: { paymentId: string; referenceId: string }) => [() => Promise<Answer>, () => Promise<Answer>]]> = [
      ["the same message twice", (p) => [() => tell(p.referenceId), () => tell(p.referenceId)]],
      ["mark paid twice", (p) => [() => mark(p.paymentId), () => mark(p.paymentId)]],
      ["mark paid and the message", (p) => [() => mark(p.paymentId), () => tell(p.referenceId)]],
      ["the message and mark paid", (p) => [() => tell(p.referenceId), () => mark(p.paymentId)]],
    ];
    const oneMembership = async (paymentId: string, answers: Answer[]) => {
      expect(answers.map((a) => a.status)).toEqual([200, 200]);
      expect(await added()).toBe(1);
      const { membershipId } = await db().platformPayment.findUniqueOrThrow({ where: { id: paymentId } });
      expect(membershipId).toBeTruthy();
      expect(answers.map((a) => a.body.data.membership?.id)).toEqual([membershipId, membershipId]);
      expect(await status(paymentId)).toBe("PAID");
    };
    for (const [what, sides] of pairs) {
      it(`${what}, at once: one membership, and both answers name it`, async () => {
        const p = await owed();
        const [a, b] = sides(p);
        await oneMembership(p.paymentId, await meet(what.replace(/ /g, "-"), a, b));
        metUncommitted();
      });
      it(`${what}, one after the other: one membership, and both answers name it`, async () => {
        const p = await owed();
        const [a, b] = sides(p);
        await oneMembership(p.paymentId, [await a(), await b()]);
      });
    }
    it("mark paid at another Company's address: 404, and nothing is written", async () => {
      const p = await owed();
      expect((await mark(p.paymentId, await aCompany("Stranger (invented)"))).status).toBe(404);
      expect([await status(p.paymentId), await added()]).toEqual(["PENDING", 0]);
    });
    const refused: Array<[string, Message]> = [
      ["code 2001 and the payer declined", { ...APPROVED, params: { ...APPROVED.params, state: "DECLINED" } }],
      ["code 2001 and no state", { ...APPROVED, params: { txAmount: "49.50" } }],
      ["approved for another amount", { ...APPROVED, params: { ...APPROVED.params, txAmount: "1.00" } }],
      ["approved in another currency", { ...APPROVED, params: { ...APPROVED.params, currency: "SLSH" } }],
      ["approved with no amount", { ...APPROVED, params: { state: "APPROVED" } }],
    ];
    for (const [what, body] of refused) {
      it(`${what}: not paid, and the right message still pays it`, async () => {
        const p = await owed();
        expect((await tell(p.referenceId, body)).status).toBe(200);
        expect([await status(p.paymentId), await added()]).toEqual(["PENDING", 0]);
        expect((await tell(p.referenceId)).status).toBe(200);
        expect([await status(p.paymentId), await added()]).toEqual(["PAID", 1]);
      });
    }
    it("a refusal that arrives after it was paid does not undo it", async () => {
      const p = await owed();
      await tell(p.referenceId);
      await tell(p.referenceId, { responseCode: "5310", params: { state: "DECLINED" } });
      expect(await status(p.paymentId)).toBe("PAID");
      expect((await db().platformWaafiPayTransaction.findUniqueOrThrow({ where: { referenceId: p.referenceId } })).status).toBe("COMPLETED");
    });
    it("WaafiPay does not answer: the payment stays waiting, and its late approval pays it", async () => {
      waafi.replies.API_PURCHASE = "silent";
      waafi.impatient = true;
      const out = await withinPatience(call("platformPay", { params: { id: ids.company }, body: { phone: PHONE } }));
      expect(out).toMatchObject({ status: 504, body: { success: false, code: "OUTCOME_UNKNOWN" } });
      const { paymentId, referenceId } = out.body.data;
      expect(await status(paymentId)).toBe("PENDING");
      await tell(referenceId);
      expect([await status(paymentId), await added()]).toEqual(["PAID", 1]);
    });
  });

  // ---------------------------------------------------------------- 5, 6 and 7
  it("19.99 owed is charged as 19.99", async () => {
    const invoiceId = await bill(19.99);
    expect((await pay(invoiceId)).status).toBe(200);
    expect(asked("API_PURCHASE")[0].params.transactionInfo.amount).toBe(19.99);
    expect(await owes(invoiceId)).toBe(0);
  });
  it("every call to WaafiPay has a time limit, and it ends before the attempt's five minutes", async () => {
    const { paymentId } = await paid();
    await refund(paymentId);
    const svc = await import("@/services/waafipay.service");
    await svc.verifyWaafiPayCredentials((await svc.getCompanyWaafiPayCredentials(ids.company))!);
    await svc.initiatePlatformPurchase({ companyId: ids.company, amount: 1, phone: PHONE, referenceId: "plat_limit", description: "x" });
    expect(waafi.asked.map((a) => a.service)).toEqual(["API_PURCHASE", "API_REVERSAL", "API_GETSERVICES", "API_PURCHASE"]);
    expect(waafi.limits).toHaveLength(4);
    for (const ms of waafi.limits) expect(ms).toSatisfy((x: unknown) => typeof x === "number" && x > 0 && x <= svc.WAAFI_TIME_LIMIT_MS.purchase);
    // A purchase waits longer than WaafiPay gives the payer, and an attempt is judged unknown only after that wait.
    expect(svc.WAAFI_TIME_LIMIT_MS.purchase).toBeGreaterThan(svc.WAAFI_APPROVAL_WINDOW_MS);
    expect(svc.WAAFI_STALE_PROCESSING_MS).toBeGreaterThan(svc.WAAFI_TIME_LIMIT_MS.purchase);
  });
  it("a tenant cancels their own attempt, and not another tenant's", async () => {
    const invoiceId = await bill();
    waafi.replies.API_PURCHASE = "waiting";
    const { referenceId } = (await pay(invoiceId)).body.data;
    const cancel = (id: string) => call("tenantCancel", { user: { id, companyId: ids.company, role: "TENANT" }, params: { invoiceId, referenceId } });
    expect(await cancel(ids.otherUser)).toMatchObject({ status: 404, body: { success: false, error: "Payment transaction not found" } });
    expect((await attempts(invoiceId))[0].status).toBe("PROCESSING");
    expect(await cancel(ids.tenantUser)).toMatchObject({ status: 200, body: { data: { status: "CANCELLED" } } });
  });
  it("a callback without a signature is refused, with the Company's token too, and changes nothing", async () => {
    const invoiceId = await bill();
    waafi.replies.API_PURCHASE = "waiting";
    const { referenceId } = (await pay(invoiceId)).body.data;
    const before = await attempts(invoiceId);
    const out = await call("callback", { query: { token: (await settings()).webhookSecret }, body: { responseCode: "2001", params: { state: "APPROVED", referenceId, txAmount: "380.00" } } });
    expect(await attempts(invoiceId)).toEqual(before);
    expect(await payments()).toEqual([]);
    expect(out).toMatchObject({ status: 403, body: "forbidden" });
  });

  // ================================================================ round 2
  describe("an outcome that is not known is never ended in silence", () => {
    for (const how of ["silent", "cut", "broken"] as const) {
      it(`time runs out (${how}): the alarm at once, the payer is told to wait, and past every limit it still stands in the way`, async () => {
        const invoiceId = await bill();
        waafi.replies.API_PURCHASE = how;
        waafi.impatient = true;
        expect(await withinPatience(pay(invoiceId))).toMatchObject({ status: 200, body: { data: { status: "PENDING", responseMsg: CHECKING } } });
        expect(await alarms()).toEqual(["WAAFI_APPROVED_NOT_RECORDED OUTCOME_UNKNOWN"]);
        const [tx] = await attempts(invoiceId);
        await longAgo(invoiceId);
        for (let i = 0; i < 2; i++) await reconcile(invoiceId);
        expect(await call("status", { params: { invoiceId, referenceId: tx.referenceId } })).toMatchObject({ status: 200, body: { data: { status: "PENDING", responseMsg: CHECKING } } });
        await blockedEverywhere(invoiceId, tx.referenceId);
        expect(asked("API_PURCHASE")).toHaveLength(1);
        expect(await alarms()).toHaveLength(1);
        for (let i = 0; i < 2; i++) expect((await signed("authorization", tx.referenceId, "APPROVED")).body).toBe("OK");
        expect(await payments()).toEqual([{ amount: 380, status: "PAID" }]);
        expect(await till()).toBe(380);
      });
    }
    it("the payer ignores the prompt and WaafiPay says so: the attempt ends, with no alarm, and the next one goes out", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "timedout";
      expect((await pay(invoiceId)).body.data.status).toBe("CANCELLED");
      expect(await alarms()).toEqual([]);
      waafi.replies.API_PURCHASE = "approved";
      expect((await pay(invoiceId)).status).toBe(200);
      expect((await attempts(invoiceId)).map((t) => t.status)).toEqual(["CANCELLED", "COMPLETED"]);
    });
    it("age is judged by the database's clock: a server whose clock runs 30 minutes fast ends nothing", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "waiting";
      expect((await pay(invoiceId)).status).toBe(200);
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 30 * 60_000 });
      try {
        await reconcile(invoiceId);
        expect(await call("status", { params: { invoiceId, referenceId: (await attempts(invoiceId))[0].referenceId } })).toMatchObject({ body: { data: { status: "PROCESSING" } } });
      } finally {
        vi.useRealTimers();
      }
      expect((await attempts(invoiceId)).map((t) => [t.status, t.responseMsg === CHECKING])).toEqual([["PROCESSING", false]]);
      expect(await alarms()).toEqual([]);
    });
  });

  describe("settle with WaafiPay", () => {
    const unknownAttempt = async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "silent";
      waafi.impatient = true;
      await withinPatience(pay(invoiceId));
      Object.assign(waafi, { replies: {}, impatient: false });
      return { invoiceId, referenceId: (await attempts(invoiceId))[0].referenceId };
    };
    const closed = async () => db().alarmSeen.count({ where: { companyId: ids.company } });
    const settled = async () => (await db().auditLog.findMany({ where: { companyId: ids.company, action: "WAAFIPAY_SETTLED" }, select: { entityId: true, userId: true } })).map((a) => [a.entityId, a.userId]);
    const unknownRefund = async () => {
      const p = await paid();
      waafi.replies.API_REVERSAL = "cut";
      expect((await refund(p.paymentId)).body.code).toBe("REFUND_OUTCOME_UNKNOWN");
      waafi.replies = {};
      return p;
    };
    const refundedOnce = async (invoiceId: string) => {
      expect(await payments()).toEqual([{ amount: 380, status: "REFUNDED" }]);
      expect([await owes(invoiceId), await till(), await cashReturned()]).toEqual([380, 0, [380]]);
    };

    it("a manager cannot settle, the API refuses it, and nothing is written", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      expect(await settle(invoiceId, referenceId, TAKEN, asManager())).toMatchObject({ status: 403, body: { success: false } });
      expect(await settle(invoiceId, referenceId, TAKEN, asTenant())).toMatchObject({ status: 403, body: { success: false } });
      expect([await payments(), (await attempts(invoiceId))[0].status, await settled(), await closed()]).toEqual([[], "PENDING", [], 0]);
    });
    it("money taken needs WaafiPay's transaction number and a reason", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      expect(await settle(invoiceId, referenceId, { outcome: "TAKEN", reason: "Seen" })).toMatchObject({ status: 400 });
      expect(await settle(invoiceId, referenceId, { outcome: "TAKEN", waafiTransactionId: "w-1" })).toMatchObject({ status: 400 });
      expect(await payments()).toEqual([]);
    });
    it("money taken: recorded once, the alarm closed, an audit entry; WaafiPay's later word agrees, or raises a new alarm", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      expect(await settle(invoiceId, referenceId, TAKEN)).toMatchObject({ status: 200, body: { success: true, data: { status: "COMPLETED" } } });
      expect(await payments()).toEqual([{ amount: 380, status: "PAID" }]);
      expect([await owes(invoiceId), await till(), await closed(), await settled()]).toEqual([0, 380, 1, [[referenceId, ids.admin]]]);
      expect(await settle(invoiceId, referenceId, TAKEN)).toMatchObject({ status: 409 });
      await signed("authorization", referenceId, "APPROVED");
      expect([await payments(), await alarms()]).toEqual([[{ amount: 380, status: "PAID" }], ["WAAFI_APPROVED_NOT_RECORDED OUTCOME_UNKNOWN"]]);
      await signed("authorization", referenceId, "DECLINED");
      expect(await payments()).toEqual([{ amount: 380, status: "PAID" }]);
      expect(await alarms()).toEqual(["WAAFI_APPROVED_NOT_RECORDED OUTCOME_UNKNOWN", "WAAFI_APPROVED_NOT_RECORDED SETTLEMENT_CONTRADICTED"]);
    });
    it("no money taken: the attempt ends and the next is charged once; WaafiPay's later approval is still recorded, with an alarm", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      expect(await settle(invoiceId, referenceId, NOT_TAKEN)).toMatchObject({ status: 200, body: { data: { status: "FAILED" } } });
      expect([await closed(), await settled()]).toEqual([1, [[referenceId, ids.admin]]]);
      await signed("authorization", referenceId, "DECLINED");
      expect(await alarms()).toEqual(["WAAFI_APPROVED_NOT_RECORDED OUTCOME_UNKNOWN"]);
      expect((await pay(invoiceId)).status).toBe(200);
      expect([asked("API_PURCHASE").length, await till()]).toEqual([2, 380]);
      await signed("authorization", referenceId, "APPROVED");
      expect(await payments()).toEqual([{ amount: 380, status: "PAID" }, { amount: 380, status: "PAID" }]);
      expect(await alarms()).toContain("WAAFI_APPROVED_NOT_RECORDED SETTLEMENT_CONTRADICTED");
    });
    it("an attempt WaafiPay may still answer is not settled", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "waiting";
      const { referenceId } = (await pay(invoiceId)).body.data;
      expect(await settle(invoiceId, referenceId, TAKEN)).toMatchObject({ status: 409, body: { code: "NOT_UNKNOWN" } });
      expect([await payments(), await settled()]).toEqual([[], []]);
    });
    it("two administrators at once, both money taken: one Payment", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      const out = await together("waafiPayTransaction.findUnique", () => settle(invoiceId, referenceId, TAKEN), () => settle(invoiceId, referenceId, TAKEN));
      expect(out.map((o) => o.status).sort()).toEqual([200, 409]);
      expect([await payments(), await till()]).toEqual([[{ amount: 380, status: "PAID" }], 380]);
    });
    it("two administrators at once, one says taken and one not: one of them stands, booked once at most", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      const out = await together("waafiPayTransaction.findUnique", () => settle(invoiceId, referenceId, TAKEN), () => settle(invoiceId, referenceId, NOT_TAKEN));
      expect(out.map((o) => o.status).sort()).toEqual([200, 409]);
      const takenWon = out[0].status === 200;
      expect([await payments(), await till(), (await attempts(invoiceId))[0].status]).toEqual(takenWon ? [[{ amount: 380, status: "PAID" }], 380, "COMPLETED"] : [[], 0, "FAILED"]);
    });
    it("settling while WaafiPay's signed approval arrives: one Payment", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      const [a, b] = await meet("settle-vs-callback", () => settle(invoiceId, referenceId, TAKEN), () => signed("authorization", referenceId, "APPROVED"));
      expect([[200, 409].includes(a.status), b.body]).toEqual([true, "OK"]);
      expect([await payments(), await till()]).toEqual([[{ amount: 380, status: "PAID" }], 380]);
    });
    it("a refund that is not known, settled as returned: recorded once, without a second reversal, the alarm closed", async () => {
      const { invoiceId, paymentId, referenceId } = await unknownRefund();
      expect(await settle(invoiceId, referenceId, RETURNED)).toMatchObject({ status: 200, body: { data: { status: "REFUNDED" } } });
      await refundedOnce(invoiceId);
      expect([asked("API_REVERSAL").length, await closed(), await settled()]).toEqual([1, 1, [[referenceId, ids.admin]]]);
      expect(await refund(paymentId)).toMatchObject({ status: 400, body: { code: "ALREADY_REFUNDED" } });
      await signed("refund", referenceId, "APPROVED");
      await refundedOnce(invoiceId);
    });
    it("a refund that is not known, settled as not returned: the claim is given back, and the refund is sent again once", async () => {
      const { invoiceId, paymentId, referenceId } = await unknownRefund();
      expect(await settle(invoiceId, referenceId, NOT_RETURNED)).toMatchObject({ status: 200, body: { data: { status: "COMPLETED" } } });
      expect([await till(), await cashReturned(), await closed()]).toEqual([380, [], 1]);
      expect((await refund(paymentId)).status).toBe(200);
      expect(asked("API_REVERSAL")).toHaveLength(2);
      await refundedOnce(invoiceId);
    });
    it("a refund still waiting for its answer is not settled", async () => {
      const { invoiceId, referenceId } = await paid();
      await db().waafiPayTransaction.updateMany({ where: { referenceId }, data: { refundClaimedAt: new Date() } as never });
      expect(await settle(invoiceId, referenceId, RETURNED)).toMatchObject({ status: 409, body: { code: "NOT_UNKNOWN" } });
      expect([await till(), await cashReturned()]).toEqual([380, []]);
    });
    it("two administrators settle a refund at once: the cash goes down once", async () => {
      const { invoiceId, referenceId } = await unknownRefund();
      const out = await together("waafiPayTransaction.findUnique", () => settle(invoiceId, referenceId, RETURNED), () => settle(invoiceId, referenceId, RETURNED));
      expect(out.map((o) => o.status).sort()).toEqual([200, 409]);
      await refundedOnce(invoiceId);
    });
    it("settling a refund while WaafiPay's own refund message arrives: the cash goes down once", async () => {
      const { invoiceId, referenceId } = await unknownRefund();
      const [a, b] = await meet("settle-refund-vs-callback", () => settle(invoiceId, referenceId, RETURNED), () => signed("refund", referenceId, "APPROVED"));
      expect([[200, 409].includes(a.status), b.body]).toEqual([true, "OK"]);
      await refundedOnce(invoiceId);
    });

    // ============================================================ round 3
    it("round 3: WaafiPay's transaction number already on another payment is refused, and nothing is written", async () => {
      await paid();
      const invoiceId = await bill(380, 4);
      waafi.replies.API_PURCHASE = "silent";
      waafi.impatient = true;
      await withinPatience(pay(invoiceId));
      Object.assign(waafi, { replies: {}, impatient: false });
      const [tx] = await attempts(invoiceId);
      // "waafi-tx-1" is the number WaafiPay gave the first payment.
      expect(await settle(invoiceId, tx.referenceId, { ...TAKEN, waafiTransactionId: "waafi-tx-1" })).toMatchObject({ status: 409, body: { success: false, code: "TRANSACTION_NUMBER_IN_USE" } });
      expect([await payments(), await till(), await settled(), (await attempts(invoiceId))[0].status]).toEqual([[{ amount: 380, status: "PAID" }], 380, [], "PENDING"]);
      expect((await settle(invoiceId, tx.referenceId, TAKEN)).status).toBe(200);
      expect(await till()).toBe(760);
    });
    it("round 3: a refund settled as returned under the payment's own number is refused", async () => {
      const { invoiceId, referenceId } = await unknownRefund();
      expect(await settle(invoiceId, referenceId, { ...RETURNED, waafiTransactionId: "waafi-tx-1" })).toMatchObject({ status: 409, body: { code: "TRANSACTION_NUMBER_IN_USE" } });
      expect([await till(), await cashReturned(), await settled()]).toEqual([380, [], []]);
    });
    it("round 3: the audit entry is written with what the settlement books: one fails, neither is kept", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      watched.failAudit = "WAAFIPAY_SETTLED";
      expect((await settle(invoiceId, referenceId, TAKEN)).status).not.toBe(200);
      expect([await payments(), await till(), await settled()]).toEqual([[], 0, []]);
      expect((await settle(invoiceId, referenceId, NOT_TAKEN)).status).not.toBe(200);
      expect([(await attempts(invoiceId))[0].status, await settled()]).toEqual(["PENDING", []]);
      watched.failAudit = null;
      // The approval the settlement stored is booked once, by reconcile, with its audit entry.
      await reconcile(invoiceId);
      expect([await payments(), await till(), await settled()]).toEqual([[{ amount: 380, status: "PAID" }], 380, [[referenceId, ids.admin]]]);
    });
    it("round 3: the refund settled as returned and its audit entry are kept together, or neither", async () => {
      const { invoiceId, referenceId } = await unknownRefund();
      watched.failAudit = "WAAFIPAY_SETTLED";
      expect((await settle(invoiceId, referenceId, RETURNED)).status).not.toBe(200);
      expect([await till(), await cashReturned(), await settled()]).toEqual([380, [], []]);
      watched.failAudit = null;
    });
    it("round 3: a payment settled as taken by hand can be cancelled with a reason; WaafiPay's own approval then records it once", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      expect((await settle(invoiceId, referenceId, TAKEN)).status).toBe(200);
      const [handSettled] = await db().financialPayment.findMany({ where: { companyId: ids.company } });
      expect(await call("cancelPayment", { params: { paymentId: handSettled.id }, body: {} })).toMatchObject({ status: 400, body: { code: "REASON_REQUIRED" } });
      expect(await call("cancelPayment", { params: { paymentId: handSettled.id }, body: { reason: "Settled by mistake: not in WaafiPay's portal" } })).toMatchObject({ status: 200 });
      expect([await payments(), await till(), await owes(invoiceId)]).toEqual([[], 0, 380]);
      expect((await attempts(invoiceId))[0].status).toBe("FAILED");
      await signed("authorization", referenceId, "APPROVED");
      await signed("authorization", referenceId, "APPROVED");
      expect([await payments(), await till(), await owes(invoiceId)]).toEqual([[{ amount: 380, status: "PAID" }], 380, 0]);
      // That one is WaafiPay's: refunded, never cancelled.
      const [confirmed] = await db().financialPayment.findMany({ where: { companyId: ids.company, isDeleted: false } });
      expect(await call("cancelPayment", { params: { paymentId: confirmed.id }, body: { reason: "Try" } })).toMatchObject({ status: 409, body: { code: "GATEWAY_PAYMENT_USE_REFUND" } });
    });
    it("round 4: a manager cannot undo an administrator's settlement: 403, and nothing changes", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      expect((await settle(invoiceId, referenceId, TAKEN)).status).toBe(200);
      const [p] = await db().financialPayment.findMany({ where: { companyId: ids.company } });
      const before = [await payments(), await till(), await owes(invoiceId), await attempts(invoiceId)];
      expect(await call("cancelPayment", { ...asManager(), params: { paymentId: p.id }, body: { reason: "Settled by mistake" } })).toMatchObject({ status: 403, body: { success: false } });
      expect([await payments(), await till(), await owes(invoiceId), await attempts(invoiceId)]).toEqual(before);
      expect((await call("cancelPayment", { params: { paymentId: p.id }, body: { reason: "Settled by mistake" } })).status).toBe(200);
    });
    it("round 4: WaafiPay's signed confirmation landing between the cancel's read and its write makes the cancel fail", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      expect((await settle(invoiceId, referenceId, TAKEN)).status).toBe(200);
      const [p] = await db().financialPayment.findMany({ where: { companyId: ids.company } });
      // The cancel has read the attempt as settled by hand only; WaafiPay's confirmation is saved before it writes.
      atRead("waafiPayTransaction.findFirst", 1, async () => {
        expect((await signed("authorization", referenceId, "APPROVED")).body).toBe("OK");
      });
      expect(await call("cancelPayment", { params: { paymentId: p.id }, body: { reason: "Settled by mistake" } })).toMatchObject({ status: 409, body: { code: "GATEWAY_PAYMENT_USE_REFUND" } });
      expect([await payments(), await till(), await owes(invoiceId), (await attempts(invoiceId))[0].status]).toEqual([[{ amount: 380, status: "PAID" }], 380, 0, "COMPLETED"]);
    });
    it("round 3: a payment settled as taken and then confirmed by WaafiPay is refunded, never cancelled", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      expect((await settle(invoiceId, referenceId, TAKEN)).status).toBe(200);
      await signed("authorization", referenceId, "APPROVED");
      const [p] = await db().financialPayment.findMany({ where: { companyId: ids.company } });
      expect(await call("cancelPayment", { params: { paymentId: p.id }, body: { reason: "Try" } })).toMatchObject({ status: 409, body: { code: "GATEWAY_PAYMENT_USE_REFUND" } });
      expect([await payments(), await till()]).toEqual([[{ amount: 380, status: "PAID" }], 380]);
    });
    it("round 3: a plain cancel of a payment on a cancelled Invoice leaves it cancelled and owing nothing", async () => {
      const { invoiceId, referenceId } = await unknownAttempt();
      const { ServiceInvoiceRegister } = await import("@/business/pm/invoices/infrastructure/service.invoice-register");
      await new ServiceInvoiceRegister().cancel(ids.company, invoiceId, "Raised by mistake", ids.admin);
      expect((await settle(invoiceId, referenceId, TAKEN)).status).toBe(200);
      const [p] = await db().financialPayment.findMany({ where: { companyId: ids.company } });
      expect(await db().invoice.findUniqueOrThrow({ where: { id: invoiceId } })).toMatchObject({ status: "CANCELLED", balance: 0, paidAmount: 380 });
      expect((await call("cancelPayment", { params: { paymentId: p.id }, body: { reason: "Settled by mistake" } })).status).toBe(200);
      // Before round 2 the recompute gave a cancelled Invoice a balance of 380 here: owed, on an Invoice nobody owes.
      expect(await db().invoice.findUniqueOrThrow({ where: { id: invoiceId } })).toMatchObject({ status: "CANCELLED", balance: 0, paidAmount: 0 });
      expect([await payments(), await till()]).toEqual([[], 0]);
    });
  });

  describe("refunds nobody had checked", () => {
    /** What each Ledger Account holds, to the cent. */
    const ledger = async () => {
      const lines = await db().journalLine.findMany({ where: { companyId: ids.company }, select: { ledgerAccountId: true, debit: true, credit: true } });
      const sum: Record<string, number> = {};
      for (const l of lines) sum[l.ledgerAccountId] = (sum[l.ledgerAccountId] ?? 0) + Math.round(l.debit * 100) - Math.round(l.credit * 100);
      return Object.fromEntries(Object.entries(sum).filter(([, v]) => v !== 0));
    };
    it("a DECLINED that arrives while the reversal waits for its answer is not lost", async () => {
      const { invoiceId, paymentId, referenceId } = await paid();
      waafi.replies.API_REVERSAL = "held";
      const asking = refund(paymentId);
      await until(() => asked("API_REVERSAL").length === 1);
      expect((await signed("refund", referenceId, "DECLINED")).body).toBe("OK");
      waafi.letGo();
      expect(await asking).toMatchObject({ status: 502, body: { code: "REFUND_FAILED" } });
      expect([await till(), await cashReturned(), await alarms()]).toEqual([380, [], []]);
      waafi.replies.API_REVERSAL = "approved";
      expect((await refund(paymentId)).status).toBe(200);
      expect(asked("API_REVERSAL")).toHaveLength(2);
      expect([await owes(invoiceId), await till(), await cashReturned()]).toEqual([380, 0, [380]]);
    });
    it("a refund of a split payment puts every figure back", async () => {
      await db().lease.update({ where: { id: ids.lease }, data: { securityDeposit: 100 } });
      const made = await call("createInvoice", {
        body: { tenantId: ids.tenant, unitId: ids.unit, leaseId: ids.lease, includeRent: true, includeSecurityDeposit: true, rentAmount: 380, rentPeriod: "MONTHLY", dueDate: "2025-03-05", periodStartDate: "2025-03-01", periodEndDate: "2025-03-30", allowWaafiPay: true },
      });
      expect(made.status).toBe(201);
      const invoiceId = made.body.data.id as string;
      const before = await ledger();
      const out = await pay(invoiceId, 200);
      expect(out.body.data.status).toBe("COMPLETED");
      const paymentId = out.body.data.financialPaymentId as string;
      expect(await call("split", { params: { paymentId }, body: { RENT: 150, SECURITY_DEPOSIT: 50 } })).toMatchObject({ status: 200 });
      expect(await db().financialPayment.findUniqueOrThrow({ where: { id: paymentId } })).toMatchObject({ allocatedRent: 150, allocatedDeposit: 50 });
      expect((await refund(paymentId)).status).toBe(200);
      expect(await payments()).toEqual([{ amount: 200, status: "REFUNDED" }]);
      expect([await owes(invoiceId), await till(), await cashReturned()]).toEqual([480, 0, [200]]);
      expect(await ledger()).toEqual(before);
    });
    it("a refund of a payment on a cancelled Invoice puts every figure back", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "waiting";
      const { referenceId } = (await pay(invoiceId)).body.data;
      const { ServiceInvoiceRegister } = await import("@/business/pm/invoices/infrastructure/service.invoice-register");
      await new ServiceInvoiceRegister().cancel(ids.company, invoiceId, "Raised by mistake", ids.admin);
      const before = await ledger();
      await signed("authorization", referenceId, "APPROVED");
      const [payment] = await db().financialPayment.findMany({ where: { companyId: ids.company } });
      expect(payment).toMatchObject({ amount: 380, status: "PAID", invoiceId });
      expect(await alarms()).toEqual(["WAAFI_OVERPAYMENT OVERPAYMENT"]);
      expect((await refund(payment.id)).status).toBe(200);
      expect([await till(), await cashReturned()]).toEqual([0, [380]]);
      expect(await db().invoice.findUniqueOrThrow({ where: { id: invoiceId } })).toMatchObject({ status: "CANCELLED", balance: 0 });
      expect(await ledger()).toEqual(before);
    });
  });

  describe("a platform payment is charged once", () => {
    const platformPay = () => call("platformPay", { params: { id: ids.company }, body: { phone: PHONE } });
    const added = async () => (await db().companyMembership.count({ where: { companyId: ids.company } })) - 1;
    const tell = (referenceId: string) =>
      call("platformCallback", { query: { token: PLATFORM_TOKEN }, body: { responseCode: "2001", params: { state: "APPROVED", txAmount: "49.50", currency: "USD", referenceId } } });
    it("WaafiPay's approving answer pays it at once, and the callback after it adds nothing", async () => {
      const out = await platformPay();
      expect(out).toMatchObject({ status: 200, body: { success: true } });
      const { paymentId, referenceId } = out.body.data;
      const status = async () => (await db().platformPayment.findUniqueOrThrow({ where: { id: paymentId } })).status;
      expect([await status(), await added()]).toEqual(["PAID", 1]);
      expect((await db().platformWaafiPayTransaction.findUniqueOrThrow({ where: { referenceId } })).status).toBe("COMPLETED");
      await tell(referenceId);
      expect([await status(), await added()]).toEqual(["PAID", 1]);
    });
    it("two pay requests at once: WaafiPay is asked once, and the other is answered 409", async () => {
      waafi.replies.API_PURCHASE = "waiting";
      const out = await together("company.findFirst", platformPay, platformPay);
      expect(asked("API_PURCHASE")).toHaveLength(1);
      expect(out.map((o) => o.status).sort()).toEqual([200, 409]);
      expect(out.find((o) => o.status === 409)!.body).toMatchObject({ success: false, code: "PAYMENT_IN_PROGRESS" });
      expect(await db().platformPayment.count({ where: { companyId: ids.company } })).toBe(1);
    });
    it("a payment marked paid ends its attempt, so the next request goes out", async () => {
      waafi.replies.API_PURCHASE = "waiting";
      const { paymentId } = (await platformPay()).body.data;
      expect((await call("markPaid", { params: { id: ids.company, paymentId } })).status).toBe(200);
      waafi.replies.API_PURCHASE = "approved";
      expect((await platformPay()).status).toBe(200);
      expect(asked("API_PURCHASE")).toHaveLength(2);
    });
  });

  // ================================================================ round 3
  describe("round 3: no cancel while WaafiPay has not answered", () => {
    const refusedCancel = { status: 409, body: { success: false, code: "NOT_ANSWERED_YET", data: { cancellable: false } } };
    const cancelsRefused = async (invoiceId: string, referenceId: string) => {
      expect(await call("tenantCancel", { ...asTenant(), params: { invoiceId, referenceId } }), "the tenant's cancel").toMatchObject(refusedCancel);
      expect(await call("adminCancel", { params: { invoiceId, referenceId } }), "the admin's cancel").toMatchObject(refusedCancel);
      expect(await call("adminCancel", { ...asManager(), params: { invoiceId, referenceId } }), "the manager's cancel").toMatchObject(refusedCancel);
    };
    it("a process died after the claim: at minute 2 nobody can cancel it, and no screen offers Cancel & try again", async () => {
      const invoiceId = await bill();
      await diesAt("companyWaafiPaySettings.findUnique", 3, () => pay(invoiceId));
      const at = new Date(Date.now() - 2 * 60_000);
      await db().waafiPayTransaction.updateMany({ where: { invoiceId }, data: { createdAt: at, updatedAt: at } });
      const [tx] = await attempts(invoiceId);
      await cancelsRefused(invoiceId, tx.referenceId);
      expect(await pay(invoiceId)).toMatchObject({ status: 409, body: { code: "PAYMENT_IN_PROGRESS", data: { referenceId: tx.referenceId, cancellable: false } } });
      expect([(await attempts(invoiceId)).map((t) => t.status), asked("API_PURCHASE")]).toEqual([["PENDING"], []]);
    });
    it("a live call: cancel is refused while WaafiPay is asked, and its late approval is recorded once", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "late";
      const paying = pay(invoiceId);
      await until(() => asked("API_PURCHASE").length === 1);
      const [tx] = await attempts(invoiceId);
      await cancelsRefused(invoiceId, tx.referenceId);
      waafi.letGo();
      expect(await paying).toMatchObject({ status: 200, body: { data: { status: "COMPLETED" } } });
      await signed("authorization", tx.referenceId, "APPROVED");
      expect([await payments(), await till(), (await attempts(invoiceId)).map((t) => t.status)]).toEqual([[{ amount: 380, status: "PAID" }], 380, ["COMPLETED"]]);
    });
    it("once WaafiPay has answered, the attempt can be cancelled, and the screens offer it", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "waiting";
      const { referenceId } = (await pay(invoiceId)).body.data;
      expect(await pay(invoiceId)).toMatchObject({ status: 409, body: { code: "PAYMENT_IN_PROGRESS", data: { cancellable: true } } });
      expect(await call("adminCancel", { ...asManager(), params: { invoiceId, referenceId } })).toMatchObject({ status: 200, body: { data: { status: "CANCELLED" } } });
    });
  });

  describe("round 3: unknown is a column", () => {
    it("set when the answer becomes unknown, cleared by WaafiPay's signed message", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "cut";
      waafi.impatient = true;
      await withinPatience(pay(invoiceId));
      const [tx] = await attempts(invoiceId);
      expect(tx.outcomeUnknownAt).toBeInstanceOf(Date);
      await signed("authorization", tx.referenceId, "APPROVED");
      expect((await attempts(invoiceId))[0]).toMatchObject({ status: "COMPLETED", outcomeUnknownAt: null });
    });
    it("cleared by an administrator's settlement", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "silent";
      waafi.impatient = true;
      await withinPatience(pay(invoiceId));
      const [tx] = await attempts(invoiceId);
      expect((await call("settle", { params: { invoiceId, referenceId: tx.referenceId }, body: { outcome: "NOT_TAKEN", reason: "Not in WaafiPay's portal" } })).status).toBe(200);
      expect((await attempts(invoiceId))[0]).toMatchObject({ status: "FAILED", outcomeUnknownAt: null });
    });
    it("the column decides, not the words: a message that reads like it is not unknown, and the column is, whatever the message", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "waiting";
      const { referenceId } = (await pay(invoiceId)).body.data;
      await db().waafiPayTransaction.updateMany({ where: { referenceId }, data: { responseMsg: CHECKING } });
      expect(await pay(invoiceId)).toMatchObject({ status: 409, body: { code: "PAYMENT_IN_PROGRESS" } });
      expect(await call("settle", { params: { invoiceId, referenceId }, body: TAKEN })).toMatchObject({ status: 409, body: { code: "NOT_UNKNOWN" } });
      await db().waafiPayTransaction.updateMany({ where: { referenceId }, data: { responseMsg: "Waiting for the payer", outcomeUnknownAt: new Date() } as never });
      expect(await pay(invoiceId)).toMatchObject({ status: 409, body: { code: "OUTCOME_UNKNOWN" } });
      expect(await call("adminCancel", { params: { invoiceId, referenceId } })).toMatchObject({ status: 409, body: { code: "OUTCOME_UNKNOWN" } });
      expect((await call("settle", { params: { invoiceId, referenceId }, body: TAKEN })).status).toBe(200);
      expect(await payments()).toEqual([{ amount: 380, status: "PAID" }]);
    });
  });

  describe("round 3: a platform payment whose answer is not known", () => {
    const platformPay = () => call("platformPay", { params: { id: ids.company }, body: { phone: PHONE } });
    const platformSettle = (referenceId: string, who: object = { user: { id: ids.admin, role: "GLOBAL_ADMIN" } }) =>
      call("platformSettle", { ...who, params: { id: ids.company, referenceId }, body: { reason: "Not in WaafiPay's portal" } });
    const faults = async () => db().auditLog.count({ where: { companyId: ids.company, entityId: "PLATFORM_PAYMENT_OUTCOME_UNKNOWN" } });
    const row = (referenceId: string) => db().platformWaafiPayTransaction.findUniqueOrThrow({ where: { referenceId } });
    const paymentStatus = async (paymentId: string) => (await db().platformPayment.findUniqueOrThrow({ where: { id: paymentId } })).status;
    it("two charges are impossible after 8 minutes: neither age nor a new request ends it; only a platform administrator's not taken", async () => {
      waafi.replies.API_PURCHASE = "silent";
      waafi.impatient = true;
      const first = await withinPatience(platformPay());
      expect(first).toMatchObject({ status: 504, body: { code: "OUTCOME_UNKNOWN" } });
      Object.assign(waafi, { replies: {}, impatient: false });
      const { paymentId, referenceId } = first.body.data;
      const at = new Date(Date.now() - 20 * 60_000);
      await db().platformWaafiPayTransaction.updateMany({ where: { referenceId }, data: { createdAt: at, updatedAt: at } });
      for (let i = 0; i < 2; i++) expect(await platformPay()).toMatchObject({ status: 409, body: { code: "OUTCOME_UNKNOWN", data: { referenceId, checking: true } } });
      expect(asked("API_PURCHASE")).toHaveLength(1);
      expect([(await row(referenceId)).status, await paymentStatus(paymentId), await faults()]).toEqual(["PENDING", "PENDING", 1]);
      expect(await platformSettle(referenceId, { user: { id: ids.admin, role: "ADMIN" } })).toMatchObject({ status: 403 });
      expect(await platformSettle(referenceId)).toMatchObject({ status: 200, body: { data: { status: "FAILED" } } });
      expect([(await row(referenceId)).status, (await row(referenceId)).outcomeUnknownAt, await paymentStatus(paymentId)]).toEqual(["FAILED", null, "FAILED"]);
      expect(await db().auditLog.count({ where: { companyId: ids.company, action: "PLATFORM_WAAFIPAY_SETTLED", entityId: referenceId } })).toBe(1);
      expect((await platformPay()).status).toBe(200);
      expect(asked("API_PURCHASE")).toHaveLength(2);
    });
    it("mark paid decides it too, and the next charge goes out", async () => {
      waafi.replies.API_PURCHASE = "cut";
      waafi.impatient = true;
      const { paymentId, referenceId } = (await withinPatience(platformPay())).body.data;
      Object.assign(waafi, { replies: {}, impatient: false });
      expect((await row(referenceId)).outcomeUnknownAt).toBeInstanceOf(Date);
      expect((await platformPay()).body.code).toBe("OUTCOME_UNKNOWN");
      expect((await call("markPaid", { params: { id: ids.company, paymentId } })).status).toBe(200);
      expect(await row(referenceId)).toMatchObject({ status: "COMPLETED", outcomeUnknownAt: null });
      expect((await platformPay()).status).toBe(200);
    });
    it("WaafiPay's clear refusal ends it at once, with no never-answered alarm, and nothing to settle", async () => {
      waafi.replies.API_PURCHASE = "declined";
      const out = await platformPay();
      expect(out.status).toBe(400);
      const { paymentId, referenceId } = out.body.data;
      expect([(await row(referenceId)).status, (await row(referenceId)).outcomeUnknownAt, await paymentStatus(paymentId), await faults()]).toEqual(["CANCELLED", null, "FAILED", 0]);
      expect(await platformSettle(referenceId)).toMatchObject({ status: 409, body: { code: "NOT_UNKNOWN" } });
      waafi.replies = {};
      expect((await platformPay()).status).toBe(200);
    });
  });
}
