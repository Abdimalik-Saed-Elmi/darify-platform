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
import { race, record, type Raw } from "./pg-race";

export type WaafiEngine = { name: "postgres" | "mongo"; prisma: PrismaClient; raw: Raw; schema: string };

// ------------------------------------------------------------------ the app's reads, watched
type Hook = (key: string) => Promise<void>;
/** On globalThis: the mocked `@/lib/prisma` loads its own copy of this module after vi.resetModules(). */
const watched = ((globalThis as { __waafiOnce?: { hook: Hook | null; side: AsyncLocalStorage<string> } }).__waafiOnce ??= { hook: null, side: new AsyncLocalStorage<string>() });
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
/** unclear: an answer without a state. silent: the request is taken and never answered. cut: the line drops. broken: a gateway's 502. */
type Reply = "approved" | "declined" | "waiting" | "unclear" | "silent" | "cut" | "broken";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Asked = { service: string; params: Record<string, any> };
const waafi = { url: "", asked: [] as Asked[], replies: {} as Record<string, Reply>, limits: [] as unknown[], impatient: false };
const asked = (service: string) => waafi.asked.filter((a) => a.service === service);
function answer(how: Reply, p: Asked["params"]) {
  const referenceId = p.transactionInfo?.referenceId;
  if (how === "declined") return { responseCode: "5310", errorCode: "E10205", responseMsg: "RCS_USER_REJECTED", params: { state: "DECLINED", referenceId } };
  const ok = { responseCode: "2001", errorCode: "0", responseMsg: "RCS_SUCCESS" };
  if (how === "waiting") return { ...ok, params: { state: "PENDING", referenceId } };
  if (how === "unclear") return { ...ok, params: {} };
  return { ...ok, params: { state: "APPROVED", referenceId, transactionId: "waafi-tx-1" } };
}

// ------------------------------------------------------------------ the app's handlers
type Handler = (req: never, res: never) => Promise<unknown>;
const HANDLERS = {
  createInvoice: async () => (await import("@/controller/admin/financial/InvoiceController")).createInvoice,
  pay: async () => (await import("@/controller/admin/financial/WaafiPayInvoiceController")).adminPayInvoiceWaafi,
  refund: async () => (await import("@/controller/admin/financial/PaymentController")).refundWaafiPayment,
  callback: async () => (await import("@/controller/public/WaafiPayWebhookController")).waafiPayCallbackWebhook,
  tenantCancel: async () => (await import("@/controller/tenant/TenantInvoiceController")).cancelTenantWaafiPayment,
  platformPay: async () => (await import("@/controller/global/billing/PlatformWaafiPayController")).paySubscriptionWaafi,
  platformCallback: async () => (await import("@/controller/public/PlatformWaafiPayWebhookController")).platformWaafiPayWebhook,
  markPaid: async () => (await import("@/controller/global/billing/MembershipController")).markSubscriptionPaymentPaid,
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
  let ids: { company: string; admin: string; unit: string; lease: string; tenant: string; tenantUser: string; otherUser: string; till: string };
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
    Object.assign(waafi, { asked: [], replies: {}, limits: [], impatient: false });
    const tag = `${process.pid}.${++n}`;
    const p = db();
    const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
    const company = await aCompany("Once Homes (invented)");
    const user = async (name: string, role: string) => (await p.user.create({ data: { name, email: `${name.replace(" ", ".")}.${tag}@example.test`, password: "not-a-login", role, companyId: company } as never })).id;
    const admin = await user("Once Admin", "ADMIN");
    const tenantUser = await user("Once Tenant", "TENANT");
    const otherUser = await user("Other Tenant", "TENANT");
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
    ids = { company, admin, unit, lease, tenant, tenantUser, otherUser, till };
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
  const alarms = async () => (await db().postingFailure.findMany({ where: { companyId: ids.company }, select: { operation: true, errorName: true } })).map((a) => `${a.operation} ${a.errorName}`);
  /** Past the five minutes of today's rules, without waiting for them. */
  const sixMinutesOn = (invoiceId: string) => db().waafiPayTransaction.updateMany({ where: { invoiceId }, data: { updatedAt: new Date(Date.now() - 6 * 60_000) } });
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
    it("a crash between the claim and the call: 409 until the five minutes are over, then a new attempt is charged once", async () => {
      const invoiceId = await bill();
      // The third read of the settings is the one made to send the request: the claim is already there.
      await diesAt("companyWaafiPaySettings.findUnique", 3, () => pay(invoiceId));
      expect(asked("API_PURCHASE")).toEqual([]);
      expect(await attempts(invoiceId)).toMatchObject([{ status: "PENDING" }]);
      expect(await pay(invoiceId)).toMatchObject({ status: 409, body: { code: "PAYMENT_IN_PROGRESS" } });
      await sixMinutesOn(invoiceId);
      expect((await pay(invoiceId)).status).toBe(200);
      expect(asked("API_PURCHASE")).toHaveLength(1);
      expect((await attempts(invoiceId)).map((t) => t.status)).toEqual(["CANCELLED", "COMPLETED"]);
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
      it(`no answer (${why}): the attempt waits, a second is refused, and the late approval is recorded once`, async () => {
        const invoiceId = await bill();
        waafi.replies.API_PURCHASE = how;
        waafi.impatient = true;
        expect(await withinPatience(pay(invoiceId))).toMatchObject({ status: 200, body: { success: true, data: { status: "PENDING" } } });
        const [tx] = await attempts(invoiceId);
        expect(tx).toMatchObject({ status: "PENDING", completedAt: null });
        expect(await pay(invoiceId)).toMatchObject({ status: 409, body: { code: "PAYMENT_IN_PROGRESS" } });
        expect(asked("API_PURCHASE")).toHaveLength(1);
        for (let i = 0; i < 2; i++) expect((await signed("authorization", tx.referenceId, "APPROVED")).body).toBe("OK");
        expect(await payments()).toEqual([{ amount: 380, status: "PAID" }]);
        expect(await till()).toBe(380);
      });
    }
    it("a late approval after the five minutes is still recorded, once", async () => {
      const invoiceId = await bill();
      waafi.replies.API_PURCHASE = "silent";
      waafi.impatient = true;
      await withinPatience(pay(invoiceId));
      await sixMinutesOn(invoiceId);
      await (await import("@/services/financial/waafi-invoice-payment.service")).reconcileInFlightWaafiTransactions(invoiceId);
      const [tx] = await attempts(invoiceId);
      expect(tx).toMatchObject({ status: "CANCELLED", responseCode: "5309" });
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
      await db().waafiPayTransaction.updateMany({ where: { invoiceId }, data: { refundClaimedAt: new Date(Date.now() - 6 * 60_000) } as never });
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
    for (const ms of waafi.limits) expect(ms).toSatisfy((x: unknown) => typeof x === "number" && x > 0 && x < svc.WAAFI_STALE_PROCESSING_MS);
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
}
