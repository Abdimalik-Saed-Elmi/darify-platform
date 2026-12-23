/**
 * TWO REQUESTS ON ONE INVOICE, ONE RENT PERIOD OR ONE UTILITY CHARGE AT THE SAME MOMENT. The same cases on both
 * engines: invoice-overlap.race.postgres.test.ts and invoice-overlap.race.mongo.test.ts each give this module their
 * real client. Every case asserts what the same two requests leave when they come one after the other.
 *
 * Two ways of making them meet:
 *   race      (pg-race.ts) side A is held before it commits until side B has met its uncommitted write;
 *   together  each side's nth read of the rent periods already invoiced waits for the other's, so both have looked
 *             before either has written. The client handed to the app must be `watchPeriodReads(client)`.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { race, record, type Raw, type RaceOutcome } from "./pg-race";

export type OverlapEngine = { name: "postgres" | "mongo"; prisma: PrismaClient; raw: Raw; schema: string };

// ------------------------------------------------------------------ both look before either writes
type Meeting = { nth: Record<string, number>; seen: Map<string, number>; arrived: Set<string>; open: () => void; opened: Promise<void> };
/** On globalThis: the mocked `@/lib/prisma` loads its own copy of this module after vi.resetModules(). */
const shared = ((globalThis as { __invoiceOverlap?: { side: AsyncLocalStorage<string>; meeting: Meeting | null } }).__invoiceOverlap ??= { side: new AsyncLocalStorage<string>(), meeting: null });

async function arrive(): Promise<void> {
  const side = shared.side.getStore();
  const m = shared.meeting;
  if (!side || !m || m.arrived.has(side)) return;
  m.seen.set(side, (m.seen.get(side) ?? 0) + 1);
  if (m.seen.get(side) !== m.nth[side]) return;
  m.arrived.add(side);
  if (m.arrived.size === 2) m.open();
  await m.opened;
}

type Fields = Record<string | symbol, unknown>;
const bound = (t: Fields, p: string | symbol) => {
  const v = t[p];
  return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
};
/** The app's client, the one inside a transaction included, with each read of the invoiced rent periods announced. */
export function watchPeriodReads<T extends object>(client: T): T {
  const invoices = (d: Fields) =>
    new Proxy(d, {
      get: (t, p) =>
        p !== "findMany"
          ? bound(t, p)
          : async (args: { select?: Fields } | undefined) => {
              const rows = await (t.findMany as (a: unknown) => Promise<unknown>)(args);
              if (args?.select && "rentPeriods" in args.select) await arrive();
              return rows;
            },
    });
  const watched = (c: Fields): Fields =>
    new Proxy(c, {
      get: (t, p) => {
        if (p === "invoice") return invoices(t[p] as Fields);
        // A transaction's own client has no $transaction, and the app tells the two apart by that.
        if (p !== "$transaction" || typeof t[p] !== "function") return bound(t, p);
        return (work: unknown, ...rest: unknown[]) =>
          (t.$transaction as (...a: unknown[]) => unknown).call(t, typeof work === "function" ? (tx: Fields) => (work as (x: unknown) => unknown)(watched(tx)) : work, ...rest);
      },
    });
  return watched(client as Fields) as T;
}

/** Run both so that each has read the invoiced periods (its nth such read; two numbers when the sides differ) before either writes. */
async function together<T>(nth: number | [number, number], a: () => Promise<T>, b: () => Promise<T>): Promise<[T, T]> {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  const [A, B] = typeof nth === "number" ? [nth, nth] : nth;
  const m: Meeting = { nth: { A, B }, seen: new Map(), arrived: new Set(), open, opened };
  shared.meeting = m;
  // A side that ends without reading must not leave the other waiting; then the two did not meet and the case fails.
  const run = (side: string, work: () => Promise<T>) => shared.side.run(side, work).finally(open);
  try {
    const out = await Promise.all([run("A", a), run("B", b)]);
    expect(m.arrived.size, "both requests read the invoiced periods before either wrote").toBe(2);
    return out;
  } finally {
    shared.meeting = null;
  }
}

// ------------------------------------------------------------------ the cases
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = { status: number; body: Record<string, any> };
type Handler = (req: never, res: never) => Promise<unknown>;
const day = (m: number, d: number) => new Date(Date.UTC(2025, m - 1, d));
const TAKEN = /^An invoice for this billing period already exists/;

export function invoiceOverlapCases(engine: () => OverlapEngine): void {
  const db = () => engine().prisma;
  let n = 0;
  let ids: { company: string; admin: string; building: string; tenant: string; account: string; method: string };
  let here: { unit: string; lease: string };
  let there: { unit: string; lease: string };
  let met: RaceOutcome<unknown, unknown>["releasedBecause"] | null = null;

  beforeAll(async () => {
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    // Loaded beforehand, so that a side of a race spends its time in the database.
    await Promise.all([invoices(), payments(), import("@/business/pm/invoices/presentation/invoices.controller"), import("@/business/pm/invoices/infrastructure/service.invoice-register"), import("@/services/utility/utility-charge.service"), import("@/business/pm/utility-charges/infrastructure/utility-charge-handlers")]);
  }, 120_000);
  /** After the case's own assertions, so that a case that fails says what was left behind as well. */
  afterEach(() => {
    if (met) expect(met, "the second request met the first one's uncommitted write").toBe("B waits on a lock");
  });

  beforeEach(async () => {
    met = null;
    const tag = `${process.pid}.${++n}`;
    const p = db();
    const company = (await p.company.create({ data: { name: "Overlap Homes (invented)", phone: "+252610000000", email: `overlap.${tag}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
    const admin = (await p.user.create({ data: { name: "Overlap Admin", email: `overlap.admin.${tag}@example.test`, password: "not-a-login", role: "ADMIN", companyId: company } as never })).id;
    const building = (await p.building.create({ data: { companyId: company, name: "Overlap Heights" } })).id;
    const tenant = (await p.tenant.create({ data: { companyId: company, displayName: "Overlap Tenant" } })).id;
    await p.booksSettings.create({ data: { companyId: company, booksStartDate: day(1, 1) } });
    await (await import("@/services/books/books.service")).ensureChartOfAccounts(p as never, company);
    const account = (await p.account.create({ data: { companyId: company, name: "Till", type: "MOBILE_MONEY", balance: 0, bookRef: null } })).id;
    const method = (await p.paymentMethod.create({ data: { companyId: company, name: "Cash" } })).id;
    await (await import("@/utils/company-settings")).getOrCreateCompanySettings(company);
    ids = { company, admin, building, tenant, account, method };
    // Both number counters exist: what the two requests can lose to each other is the Invoice, not a first use.
    const numbers = await import("@/services/financial/account-ledger.service");
    await numbers.generateInvoiceNumber(company);
    await numbers.generateReceiptNumber(company);
    here = await letUnit("101");
    there = await letUnit("102");
  }, 60_000);

  const letUnit = async (unitNumber: string, securityDeposit = 0) => {
    const p = db();
    const unit = (await p.unit.create({ data: { companyId: ids.company, buildingId: ids.building, unitNumber, floorNumber: 1 } })).id;
    const lease = (await p.lease.create({ data: { companyId: ids.company, unitId: unit, status: "ACTIVE", startDate: day(1, 1), endDate: null, rentAmount: 100, paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit, currency: "USD" } })).id;
    await p.leaseTenant.create({ data: { leaseId: lease, tenantId: ids.tenant, role: "PRIMARY", isActive: true, ...(engine().name === "postgres" ? { companyId: ids.company } : {}) } as never });
    return { unit, lease };
  };

  const call = async (handler: Handler, body: unknown, params: Record<string, string> = {}): Promise<Answer> => {
    const out: Answer = { status: 200, body: {} };
    const res = { status(s: number) { out.status = s; return res; }, json(b: Record<string, unknown>) { out.body = b; return res; } };
    await handler({ user: { id: ids.admin, companyId: ids.company, role: "ADMIN" }, body, params, query: {}, headers: {}, get: () => undefined } as never, res as never);
    return out;
  };
  const invoices = async () => (await import("@/business/pm/invoices/infrastructure/invoice-write-handlers")) as unknown as Record<string, Handler>;
  const payments = async () => (await import("@/business/pm/payments/infrastructure/payment-handlers")) as unknown as Record<string, Handler>;
  const march = { periodStartDate: "2025-03-01", periodEndDate: "2025-03-31" };
  const april = { periodStartDate: "2025-04-01", periodEndDate: "2025-04-30" };
  const create = async (more: Record<string, unknown> = {}) =>
    call((await invoices()).createInvoice, { tenantId: ids.tenant, unitId: here.unit, leaseId: here.lease, includeRent: true, rentAmount: 100, rentPeriod: "MONTHLY", dueDate: "2025-03-05", ...march, ...more });
  const billed = async (more: Record<string, unknown> = {}): Promise<string> => {
    const made = await create(more);
    expect(made).toMatchObject({ status: 201 });
    return made.body.data.id;
  };
  const edit = async (invoiceId: string, body: object) => call((await invoices()).updateInvoice, body, { invoiceId });
  const bulk = async (leases: string[]) => call((await invoices()).bulkInvoiceGenerate, { periodStart: "2025-03-01", periodEnd: "2025-03-31", selections: leases.map((leaseId) => ({ leaseId })) });
  const auto = async () => call((await invoices()).autoGenerateInvoices, {});
  const cancel = async (invoiceId: string) => {
    const { InvoicesController } = await import("@/business/pm/invoices/presentation/invoices.controller");
    const { ServiceInvoiceRegister } = await import("@/business/pm/invoices/infrastructure/service.invoice-register");
    const c = new InvoicesController(new ServiceInvoiceRegister());
    return call((q, s) => c.cancelInvoice(q, s) as Promise<unknown>, { reason: "wrong tenant" }, { invoiceId });
  };
  const payment = (invoiceId: string, amount = 100) => ({ invoiceId, tenantId: ids.tenant, unitId: here.unit, amount, paymentMethodId: ids.method, accountId: ids.account, paymentMonth: "2025-03", paidAt: "2025-03-10T09:00:00.000Z" });
  const pay = async (invoiceId: string, amount?: number) => call((await payments()).createPayment, payment(invoiceId, amount));

  const invoice = (id: string) => db().invoice.findUniqueOrThrow({ where: { id }, select: { status: true, totalAmount: true, paidAmount: true, balance: true } });
  const live = () => db().invoice.findMany({ where: { companyId: ids.company, isDeleted: false, status: { not: "CANCELLED" } }, orderBy: { createdAt: "asc" } });
  const till = async () => (await db().account.findUniqueOrThrow({ where: { id: ids.account } })).balance;
  const livePayments = () => db().financialPayment.findMany({ where: { companyId: ids.company, isDeleted: false }, select: { amount: true } });
  /** What the books hold for an Invoice now: the totals of its entries that stand. */
  const standing = async (sourceId: string) =>
    (await db().journalEntry.findMany({ where: { companyId: ids.company, sourceId }, select: { totalAmount: true, reversedAt: true, reversalOfId: true } })).filter((e) => !e.reversedAt && !e.reversalOfId).map((e) => e.totalAmount);
  const postingFailures = () => db().postingFailure.findMany({ where: { companyId: ids.company }, select: { operation: true, errorMessage: true } });

  const meet = async <A, B>(id: string, a: () => Promise<A>, b: () => Promise<B>): Promise<{ a: A; b: B; out: RaceOutcome<A, B> }> => {
    const out = await race(engine().raw, engine().schema, a, b);
    record(`invoice-overlap-${engine().name}-${id}`, out);
    met = out.releasedBecause;
    if (!out.a.ok) throw out.a.thrown;
    if (!out.b.ok) throw out.b.thrown;
    return { a: out.a.value, b: out.b.value, out };
  };

  // ---------------------------------------------------------------- an edit against a payment or a cancel
  it("edit against a payment: a note saved as the Payment lands leaves the Invoice PAID", async () => {
    const id = await billed();
    const { a, b } = await meet("edit-vs-payment", () => pay(id), () => edit(id, { notes: "called the tenant" }));
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(await invoice(id)).toEqual({ status: "PAID", totalAmount: 100, paidAmount: 100, balance: 0 });
    expect(await till()).toBe(100);
  });
  it("edit against a payment: a rent changed as the Payment lands is refused, as on any paid Invoice", async () => {
    const id = await billed();
    const { a, b } = await meet("rent-edit-vs-payment", () => pay(id), () => edit(id, { rentAmount: 50 }));
    expect(a.status).toBe(201);
    expect(b).toEqual({ status: 409, body: { success: false, error: "Paid invoices can only update notes, due date, and Waafi Pay settings" } });
    expect(await invoice(id)).toEqual({ status: "PAID", totalAmount: 100, paidAmount: 100, balance: 0 });
  });
  it("a payment against an edit: the Payment counts against the edited total", async () => {
    const id = await billed();
    const { a, b } = await meet("payment-vs-edit", () => edit(id, { rentAmount: 150 }), () => pay(id));
    expect([a.status, b.status]).toEqual([200, 201]);
    expect(await invoice(id)).toEqual({ status: "PARTIALLY_PAID", totalAmount: 150, paidAmount: 100, balance: 50 });
  });
  it("edit against a cancel: the Invoice stays CANCELLED, the edit is refused and the books stay reversed", async () => {
    const id = await billed();
    const { a, b } = await meet("edit-vs-cancel", () => cancel(id), () => edit(id, { notes: "called the tenant" }));
    expect(a.status).toBe(200);
    expect(b).toEqual({ status: 409, body: { success: false, error: "Cancelled invoices cannot be edited" } });
    expect(await invoice(id)).toMatchObject({ status: "CANCELLED", balance: 0 });
    expect(await standing(id)).toEqual([]);
  });
  it("a recount against a payment: the Invoice stays PAID", async () => {
    const id = await billed();
    const { recomputeInvoiceBalances } = await import("@/services/financial/invoice.service");
    await meet("recount-vs-payment", () => pay(id), () => recomputeInvoiceBalances(id));
    expect(await invoice(id)).toEqual({ status: "PAID", totalAmount: 100, paidAmount: 100, balance: 0 });
  });

  // ---------------------------------------------------------------- a payment against a cancel
  const REFUSED = "Cannot record payment on cancelled or fully paid invoice";
  const nothingPaid = async (id: string) => {
    expect(await livePayments()).toEqual([]);
    expect(await till()).toBe(0);
    expect(await invoice(id)).toEqual({ status: "CANCELLED", totalAmount: 100, paidAmount: 0, balance: 0 });
    expect(await standing(id)).toEqual([]);
  };
  it("payment against a cancel: the Payment is refused and no money moves", async () => {
    const id = await billed();
    const { a, b } = await meet("payment-vs-cancel", () => cancel(id), () => pay(id));
    expect(a.status).toBe(200);
    expect(b).toEqual({ status: 400, body: { success: false, error: REFUSED } });
    await nothingPaid(id);
  });
  it("bulk payment against a cancel: that row is refused and no money moves", async () => {
    const id = await billed();
    const { b } = await meet("bulk-payment-vs-cancel", () => cancel(id), async () => call((await payments()).createBulkPayments, { payments: [payment(id)] }));
    expect(b.body.data).toMatchObject({ createdCount: 0, failures: [{ invoiceId: id, error: REFUSED }] });
    await nothingPaid(id);
  });
  it("deposit settlement against a cancel: the deposit is not applied to the cancelled Invoice", async () => {
    const id = await billed();
    const { applyDepositSettlement } = await import("@/services/financial/deposit-settlement.service");
    const { withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
    const plan = { held: 100, unpaidRentToOwner: 100, damagesToOwner: 0, retainedByCompany: 0, refundToTenant: 0, rentApplications: [{ invoiceId: id, amount: 100 }] };
    const settle = () => withCashAndBankTransaction((tx) => applyDepositSettlement(tx, { companyId: ids.company, leaseId: here.lease, unitId: here.unit, plan: plan as never })).then(() => "settled", (e: Error) => e.message);
    expect((await meet("settlement-vs-cancel", () => cancel(id), settle)).b).toBe(REFUSED);
    await nothingPaid(id);
  });
  const waafi = async (invoiceId: string) => {
    const referenceId = `OVERLAP-${process.pid}-${++n}`;
    await db().waafiPayTransaction.create({ data: { referenceId, amount: 100, currency: "USD", phone: "252610000000", status: "PROCESSING", companyId: ids.company, invoiceId, tenantId: ids.tenant } as never });
    const { finalizeWaafiPayTransaction } = await import("@/services/financial/waafi-invoice-payment.service");
    return () => finalizeWaafiPayTransaction(referenceId, { responseCode: "2001", responseMsg: "approved", params: { referenceId, state: "APPROVED", transactionId: `WP-${referenceId}` } } as never);
  };
  const recordedWithAlarm = async (id: string) => {
    expect(await livePayments()).toEqual([{ amount: 100 }]);
    expect(await till()).toBe(100);
    expect((await invoice(id)).status).toBe("CANCELLED");
    const alarms = await postingFailures();
    expect(alarms.map((f) => f.operation)).toEqual(["WAAFI_OVERPAYMENT"]);
    expect(alarms[0].errorMessage).toContain("which owed 0.00");
  };
  it("WaafiPay money against a cancel: already taken, so it is recorded, with the staff alarm", async () => {
    const id = await billed();
    const { b } = await meet("waafi-vs-cancel", () => cancel(id), await waafi(id));
    expect(b).toMatchObject({ status: "COMPLETED", alreadyCompleted: false });
    await recordedWithAlarm(id);
  });
  it("control: WaafiPay money after the cancel is recorded with the same alarm; on a live Invoice with none", async () => {
    const id = await billed();
    await cancel(id);
    await (await waafi(id))();
    await recordedWithAlarm(id);
    const open = await billed(april);
    await (await waafi(open))();
    expect(await invoice(open)).toMatchObject({ status: "PAID", balance: 0 });
    expect(await postingFailures()).toHaveLength(1);
  });

  // ---------------------------------------------------------------- one rent period, billed once
  const oneMarch = async () => {
    const rows = await live();
    expect(rows).toHaveLength(1);
    expect(await standing(rows[0].id)).toEqual([100]);
  };
  it("create twice at once: one Invoice, the other request is answered 409 naming it", async () => {
    const answers = await together(1, () => create(), () => create());
    expect(answers.map((r) => r.status).sort()).toEqual([201, 409]);
    const [{ id, invoiceNumber }] = await live();
    expect(answers.find((r) => r.status === 409)!.body).toEqual({ success: false, error: `An invoice for this billing period already exists (${invoiceNumber}).`, existingInvoiceId: id, invoiceNumber });
    await oneMarch();
  });
  it("bulk-generate twice at once: one Invoice, the other run skips the lease", async () => {
    // Two leases are previewed (one read each), so a run's third read is the one that decides its Invoice.
    const answers = await together(3, () => bulk([here.lease]), () => bulk([here.lease]));
    expect(answers.map((r) => r.status)).toEqual([201, 201]);
    expect(answers.map((r) => r.body.data.createdCount).sort()).toEqual([0, 1]);
    await oneMarch();
  });
  it("auto-generate twice at once: one Invoice for each lease", async () => {
    const answers = await together(1, auto, auto);
    expect(answers.map((r) => r.status)).toEqual([201, 201]);
    expect(answers[0].body.data.createdCount + answers[1].body.data.createdCount).toBe(2);
    expect((await live()).map((i) => i.leaseId).sort()).toEqual([here.lease, there.lease].sort());
  });
  it("create against a bulk run: only that lease is skipped, the run bills the other", async () => {
    const { a, b } = await meet("bulk-vs-create", () => create(), () => bulk([here.lease, there.lease]));
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.body.data).toMatchObject({ createdCount: 1, skippedCount: 1 });
    expect((await live()).map((i) => i.leaseId).sort()).toEqual([here.lease, there.lease].sort());
  });
  it("an edit moved onto a period another request is billing: refused 409, and the Invoice stays where it was", async () => {
    const id = await billed(april);
    const { a, b } = await meet("edit-vs-create", () => create(), () => edit(id, march));
    expect(a.status).toBe(201);
    expect(b.status).toBe(409);
    expect(b.body).toMatchObject({ success: false, existingInvoiceId: a.body.data.id, error: expect.stringMatching(TAKEN) });
    expect((await db().invoice.findUniqueOrThrow({ where: { id } })).periodStartDate).toEqual(day(4, 1));
  });
  it("two edits moved onto one free period at once: one moves, the other is refused 409", async () => {
    const one = await billed(april);
    const two = await billed({ periodStartDate: "2025-05-01", periodEndDate: "2025-05-31" });
    const { a, b } = await meet("edit-vs-edit", () => edit(one, march), () => edit(two, march));
    expect([a.status, b.status]).toEqual([200, 409]);
    expect(b.body.error).toMatch(TAKEN);
    expect((await live()).filter((i) => i.periodStartDate.getTime() === day(3, 1).getTime())).toHaveLength(1);
  });
  it("two leases billed for the same period at once: both succeed", async () => {
    const answers = await together(1, () => create(), () => create({ unitId: there.unit, leaseId: there.lease }));
    expect(answers.map((r) => r.status)).toEqual([201, 201]);
    expect(await live()).toHaveLength(2);
  });
  it("one security deposit billed twice at once: one Invoice carries it", async () => {
    here = await letUnit("103", 200);
    const deposit = () => create({ includeRent: false, rentAmount: undefined, includeSecurityDeposit: true });
    const { a, b } = await meet("deposit-twice", deposit, deposit);
    expect(a.status).toBe(201);
    expect(b).toEqual({ status: 400, body: { success: false, error: "Security deposit has already been invoiced for this lease (paid or still open)" } });
    expect(await live()).toHaveLength(1);
  });
  const DEPOSIT_TAKEN = { status: 400, body: { success: false, error: "Security deposit has already been invoiced for this lease (paid or still open)" } };
  const depositsBilled = async () => (await live()).filter((i) => i.includesSecurityDeposit).map((i) => i.securityDepositAmount);
  const addDeposit = (id: string) => () => edit(id, { includeSecurityDeposit: true });
  const onlyDeposit = () => create({ includeRent: false, rentAmount: undefined, includeSecurityDeposit: true });
  it("the deposit added by an edit to two Invoices of one lease at once: one carries it", async () => {
    here = await letUnit("103", 200);
    const [one, two] = [await billed(), await billed(april)];
    const { a, b } = await meet("deposit-edit-vs-edit", addDeposit(one), addDeposit(two));
    expect(a.status).toBe(200);
    expect(b).toEqual(DEPOSIT_TAKEN);
    expect(await depositsBilled()).toEqual([200]);
    expect((await invoice(two)).totalAmount).toBe(100);
  });
  it("the deposit added by an edit while a create bills it: the edit is refused", async () => {
    here = await letUnit("103", 200);
    const id = await billed();
    const { a, b } = await meet("deposit-create-vs-edit", onlyDeposit, addDeposit(id));
    expect(a.status).toBe(201);
    expect(b).toEqual(DEPOSIT_TAKEN);
    expect(await depositsBilled()).toEqual([200]);
  });
  it("the deposit billed by a create while an edit adds it: the create is refused", async () => {
    here = await letUnit("103", 200);
    const id = await billed();
    const { a, b } = await meet("deposit-edit-vs-create", addDeposit(id), onlyDeposit);
    expect(a.status).toBe(200);
    expect(b).toEqual(DEPOSIT_TAKEN);
    expect(await depositsBilled()).toEqual([200]);
  });
  it("control: one after the other, the deposit is added once; its own Invoice may be saved again and its amount raised", async () => {
    here = await letUnit("103", 200);
    const [one, two] = [await billed(), await billed(april)];
    expect((await addDeposit(one)()).status).toBe(200);
    expect(await addDeposit(two)()).toEqual(DEPOSIT_TAKEN);
    expect((await edit(one, { includeSecurityDeposit: true, securityDepositAmount: 250 })).status).toBe(200);
    expect(await depositsBilled()).toEqual([250]);
  });
  it("control: one after the other, the second is refused; a cancelled Invoice frees its period; an Invoice may be saved on its own", async () => {
    const id = await billed();
    expect((await create()).status).toBe(409);
    expect((await bulk([here.lease])).body.data).toMatchObject({ createdCount: 0 });
    expect((await edit(id, march)).status).toBe(200);
    const next = await billed(april);
    expect((await edit(next, march)).status).toBe(409);
    expect((await edit(next, { periodStartDate: "2025-03-31", periodEndDate: "2025-04-30" })).status).toBe(200); // the boundary day only
    expect((await cancel(id)).status).toBe(200);
    expect((await create({ periodEndDate: "2025-03-30" })).status).toBe(201);
  });
  it("control: a deposit-only Invoice takes no period until it is given rent", async () => {
    here = await letUnit("103", 200);
    const deposit = await billed({ includeRent: false, rentAmount: undefined, includeSecurityDeposit: true });
    await billed();
    const turned = await edit(deposit, { includeRent: true, rentAmount: 100 });
    expect(turned.status).toBe(409);
    expect(turned.body.error).toMatch(TAKEN);
  });
  it("control: Invoices with no lease are compared by tenant and unit, as before", async () => {
    await billed({ leaseId: undefined });
    expect((await create({ leaseId: undefined })).status).toBe(409);
    expect((await create({ leaseId: undefined, unitId: there.unit })).status).toBe(201);
  });

  // ---------------------------------------------------------------- the invoicing runs
  describe("the invoicing runs", () => {
    // The clock starts in March 2025 and runs on, so the automatic run and the bulk run bill the same month.
    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true, now: new Date("2025-03-10T09:00:00Z") });
      await (await import("@/services/financial/account-ledger.service")).generateInvoiceNumber(ids.company);
      // One lease unless the case lets more, so that a run's reads can be counted.
      await db().lease.update({ where: { id: there.lease }, data: { status: "TERMINATED" } });
    });
    afterEach(() => void vi.useRealTimers());

    const run = async (selection: object = {}, leaseId = here.lease) => call((await invoices()).bulkInvoiceGenerate, { periodStart: "2025-03-01", periodEnd: "2025-03-31", selections: [{ leaseId, ...selection }] });
    const preview = async () => (await (await import("@/services/financial/bulk-invoice-generate.service")).getBulkInvoicePreview(ids.company, day(3, 1), day(3, 31))).rows;
    const made = (r: Answer) => r.body.data.createdCount as number;
    const of = async (leaseId: string) => (await live()).filter((i) => i.leaseId === leaseId).map((i) => [i.periodStartDate.toISOString().slice(0, 10), i.rentAmount, i.securityDepositAmount]);
    const MARCH = ["2025-03-01", 100, null];
    /** A rent Invoice saved by hand, 2 to 30 March: not the run's own days. */
    const byHand = (data: Record<string, unknown>) =>
      db().invoice.create({
        data: { companyId: ids.company, tenantId: ids.tenant, unitId: here.unit, buildingId: ids.building, invoiceNumber: `HAND-${process.pid}-${++n}`, totalAmount: 90, rentAmount: 90, balance: 90, dueDate: day(3, 5), periodStartDate: day(3, 2), periodEndDate: day(3, 30), ...data } as never,
      });
    /** The second run lost the number counter to the first, was run again, and then found the first's Invoice. (MongoDB does not wait, so it may lose more than once.) */
    const lostOnce = (out: RaceOutcome<unknown, unknown>) => {
      expect(out.errors.A).toEqual([]);
      expect([...new Set(out.errors.B.map((e) => e.code))]).toEqual(["P2034"]);
    };

    const pairs: Array<[string, () => Promise<Answer>, () => Promise<Answer>]> = [
      ["automatic with automatic", auto, auto],
      ["bulk with bulk", run, run],
      ["bulk with automatic", run, auto],
      ["automatic with bulk", auto, run],
    ];
    for (const [name, a, b] of pairs) {
      it(`${name} at once: the second waits for the first, then bills nothing`, async () => {
        const { a: first, b: second, out } = await meet(`runs-${name.replace(/ /g, "-")}`, () => a(), () => b());
        expect([made(first), made(second)]).toEqual([1, 0]);
        expect(await of(here.lease)).toEqual([MARCH]);
        await oneMarch();
        lostOnce(out);
      });
    }
    it("bulk with automatic, both having looked before either writes: one Invoice", async () => {
      // The bulk run's preview reads once, then the read that decides; the automatic run has only the latter.
      const answers = await together([2, 1], () => run(), auto);
      expect(answers.map(made).sort()).toEqual([0, 1]);
      await oneMarch();
    });
    it("two runs over many leases bill each once, and neither fails", async () => {
      const leases = [here.lease];
      for (let i = 0; i < 11; i++) leases.push((await letUnit(`2${i}`)).lease);
      const answers = await Promise.all([auto(), auto()]);
      expect(answers.map((r) => r.status)).toEqual([201, 201]);
      expect(made(answers[0]) + made(answers[1])).toBe(12);
      expect((await live()).map((i) => i.leaseId).sort()).toEqual([...leases].sort());
    });
    it("repeated, a run bills nothing; the next month is billed once", async () => {
      expect([made(await auto()), made(await auto()), made(await run())]).toEqual([1, 0, 0]);
      vi.setSystemTime(new Date("2025-04-10T09:00:00Z"));
      expect([made(await auto()), made(await auto())]).toEqual([1, 0]);
      expect(await of(here.lease)).toEqual([MARCH, ["2025-04-01", 100, null]]);
    });

    for (const [how, leaseId] of [["never written", undefined], ["null", null]] as const) {
      it(`an Invoice of the tenant and Unit that names no Lease (${how}) bills its period: neither run bills it again`, async () => {
        const hand = await byHand({ leaseId });
        expect(await preview()).toMatchObject([{ leaseId: here.lease, currentPeriod: { alreadyInvoiced: true, existingInvoiceNumber: hand.invoiceNumber } }]);
        expect([made(await auto()), made(await run())]).toEqual([0, 0]);
        expect(await of(here.lease)).toEqual([]);
      });
    }
    it("such an Invoice saved as a run bills the period: the run bills nothing; saved after the run's, it is refused 409", async () => {
      const unlinked = () => create({ leaseId: undefined });
      for (const each of [run, auto]) {
        const { a, b, out } = await meet("unlinked-vs-run", unlinked, () => each());
        expect([a.status, made(b)]).toEqual([201, 0]);
        lostOnce(out);
        expect(await live()).toHaveLength(1);
        await db().invoice.updateMany({ where: { companyId: ids.company }, data: { status: "CANCELLED" } });
      }
      const { a, b } = await meet("run-vs-unlinked", () => run(), unlinked);
      expect([made(a), b.status]).toEqual([1, 409]);
      expect(await live()).toHaveLength(1);
    });
    const others: Array<[string, () => Promise<Record<string, unknown>>]> = [
      ["on another Lease of the tenant and Unit", async () => ({ leaseId: (await db().lease.create({ data: { companyId: ids.company, unitId: here.unit, status: "TERMINATED", startDate: day(1, 1), endDate: day(2, 28), rentAmount: 100, currency: "USD" } as never })).id })],
      ["of another tenant", async () => ({ tenantId: (await db().tenant.create({ data: { companyId: ids.company, displayName: "Another Tenant" } })).id })],
      ["on another Unit", async () => ({ unitId: there.unit })],
      ["for utilities only", async () => ({ isUtilityOnly: true })],
      ["for a deposit only", async () => ({ rentAmount: 0 })],
      ["that was cancelled", async () => ({ status: "CANCELLED" })],
    ];
    for (const [what, data] of others) {
      it(`an Invoice ${what} does not bill the period: each run still bills it`, async () => {
        await byHand(await data());
        expect(made(await auto())).toBe(1);
        expect(await of(here.lease)).toEqual([MARCH]);
        await db().invoice.updateMany({ where: { companyId: ids.company, leaseId: here.lease }, data: { status: "CANCELLED" } });
        expect(made(await run())).toBe(1);
        expect(await of(here.lease)).toEqual([MARCH]);
      });
    }

    for (const [what, selection, first] of [
      ["with the rent", {}, ["2025-03-01", 100, 200]],
      ["alone", { includeRent: false }, ["2025-03-01", 0, 200]],
    ] as const) {
      it(`the deposit selected ${what} in two bulk runs at once: one Invoice carries it`, async () => {
        here = await letUnit("103", 200);
        const deposit = () => run({ ...selection, includeSecurityDeposit: true });
        const { a, b, out } = await meet(`runs-deposit-${what.replace(/ /g, "-")}`, deposit, deposit);
        expect([made(a), made(b)]).toEqual([1, 0]);
        expect(await of(here.lease)).toEqual([first]);
        lostOnce(out);
        expect(made(await deposit())).toBe(0);
      });
    }

    it("a Lease with no end date is billed by both runs and counted as occupied, however that is stored; an ended one is not", async () => {
      const p = db();
      const withEnd = async (unitNumber: string, endDate: Date | null | undefined) => {
        const unit = (await p.unit.create({ data: { companyId: ids.company, buildingId: ids.building, unitNumber, floorNumber: 1 } })).id;
        const lease = (await p.lease.create({ data: { companyId: ids.company, unitId: unit, status: "ACTIVE", startDate: day(1, 1), endDate, rentAmount: 100, paymentFrequency: "MONTHLY", billingPeriodMonths: 1, currency: "USD" } })).id;
        await p.leaseTenant.create({ data: { leaseId: lease, tenantId: ids.tenant, role: "PRIMARY", isActive: true, ...(engine().name === "postgres" ? { companyId: ids.company } : {}) } as never });
        return lease;
      };
      const [never, later, ended] = [await withEnd("301", undefined), await withEnd("302", day(12, 31)), await withEnd("303", day(2, 28))];
      const open = [here.lease, never, later];
      expect((await preview()).map((r) => r.leaseId).sort()).toEqual([...open].sort());
      expect(made(await run({}, never))).toBe(1);
      expect(made(await auto())).toBe(2);
      for (const lease of open) expect(await of(lease)).toEqual([MARCH]);
      expect(await of(ended)).toEqual([]);
      const { getOccupancyTrend } = await import("@/services/report/occupancy.service");
      const { series } = await getOccupancyTrend({ companyId: ids.company } as never, { from: day(2, 1), to: day(3, 31) } as never);
      // The terminated lease of the second Unit counts as it did; only the ended one leaves between the two months.
      expect(series[0].occupiedUnits - series[1].occupiedUnits).toBe(1);
    });

    it("control: one run's Invoice, utility charges and Journal Entry", async () => {
      await waiting();
      expect(made(await auto())).toBe(1);
      const [one] = await live();
      expect(one).toMatchObject({ rentAmount: 100, waterAmount: 30, notes: "Auto-generated from lease rent" });
      await carries(one.id, 130, [30]);
    });
  });

  // ---------------------------------------------------------------- utility charges
  const metered = async () => {
    const p = db();
    const { openPmBuildingAttachment } = await import("@/business/pm/building-attachment.service");
    await openPmBuildingAttachment(p as never, { companyId: ids.company, buildingId: ids.building, effectiveFrom: day(1, 1), ownerRecorded: false });
    await p.rentalUnit.create({ data: { companyId: ids.company, unitId: here.unit, effectiveFrom: day(1, 1) } as never });
    for (const type of ["WATER", "ELECTRICITY"] as const) await p.utilityCompany.create({ data: { parentCompanyId: ids.company, name: type, type, isOwnCompanyUtility: true, isActive: true, isDeleted: false, ratePerUnit: 2, fixedAmount: 0 } as never });
    return billed();
  };
  const reading = (type: "WATER" | "ELECTRICITY", currentReading: number) => async () =>
    (await import("@/services/utility/utility-charge.service")).recordUtilityCharge({ companyId: ids.company, unitId: here.unit, type, periodStart: day(3, 1), periodEnd: day(3, 31), currentReading });
  const attach = (id: string) => async () => (await import("@/services/utility/utility-charge.service")).attachPendingUtilityCharges(id);
  const waiting = () => db().utilityCharge.create({ data: { companyId: ids.company, unitId: here.unit, leaseId: here.lease, tenantId: ids.tenant, type: "WATER", periodStart: day(2, 1), periodEnd: day(2, 28), amount: 30 } as never });
  const carries = async (id: string, total: number, charges: number[]) => {
    expect(await invoice(id)).toMatchObject({ totalAmount: total, balance: total });
    expect((await db().utilityCharge.findMany({ where: { invoiceId: id }, select: { amount: true }, orderBy: { amount: "asc" } })).map((c) => c.amount)).toEqual(charges);
    expect(await standing(id)).toEqual([total]);
    expect(await postingFailures()).toEqual([]);
  };
  it("two Utility Charges recorded on one Invoice at once: both amounts are on it", async () => {
    const id = await metered();
    await meet("two-charges", reading("WATER", 10), reading("ELECTRICITY", 20));
    await carries(id, 160, [20, 40]);
  });
  it("one waiting charge added by two requests at once: it is on the Invoice once", async () => {
    const id = await metered();
    await waiting();
    await meet("attach-twice", attach(id), attach(id));
    await carries(id, 130, [30]);
  });
  it("a waiting charge added while another is recorded: both amounts are on the Invoice", async () => {
    const id = await metered();
    await waiting();
    await meet("attach-and-record", attach(id), reading("ELECTRICITY", 20));
    await carries(id, 170, [30, 40]);
  });
  it("waiting charges billed on a utility-only Invoice by two requests at once: billed once", async () => {
    await metered();
    await waiting();
    const { invoicePendingUtilityCharges } = await import("@/services/utility/utility-charge.service");
    const bill = () => invoicePendingUtilityCharges({ companyId: ids.company, leaseId: here.lease });
    const { a, b } = await meet("pending-twice", bill, bill);
    expect(a).not.toBeNull();
    expect(b).toBeNull();
    expect((await live()).filter((i) => i.isUtilityOnly)).toHaveLength(1);
  });
  const remove = (chargeId: string) => async () =>
    call(((await import("@/business/pm/utility-charges/infrastructure/utility-charge-handlers")) as unknown as Record<string, Handler>).deleteUtilityCharge, {}, { chargeId });
  const ON_INVOICE = { status: 400, body: { success: false, error: "This charge is already on an invoice; edit or cancel the invoice instead" } };
  const charge = (id: string) => db().utilityCharge.findUniqueOrThrow({ where: { id }, select: { isDeleted: true, invoiceId: true } });
  it("a waiting charge removed as an Invoice takes it: the removal is refused, the Invoice bills a live charge", async () => {
    const id = await metered();
    const c = await waiting();
    const { b } = await meet("attach-vs-delete", attach(id), remove(c.id));
    expect(b).toEqual(ON_INVOICE);
    expect(await charge(c.id)).toEqual({ isDeleted: false, invoiceId: id });
    await carries(id, 130, [30]);
  });
  it("a waiting charge removed as it is billed on its own: the removal is refused, the Invoice bills a live charge", async () => {
    await metered();
    const c = await waiting();
    const { invoicePendingUtilityCharges } = await import("@/services/utility/utility-charge.service");
    const { a, b } = await meet("bill-vs-delete", () => invoicePendingUtilityCharges({ companyId: ids.company, leaseId: here.lease }), remove(c.id));
    expect(b).toEqual(ON_INVOICE);
    expect(await charge(c.id)).toEqual({ isDeleted: false, invoiceId: a!.invoiceId });
    await carries(a!.invoiceId, 30, [30]);
  });
  it("a waiting charge added to an Invoice as it is removed: it stays removed and the Invoice does not bill it", async () => {
    const id = await metered();
    const c = await waiting();
    const { a } = await meet("delete-vs-attach", remove(c.id), attach(id));
    expect(a.status).toBe(200);
    expect(await charge(c.id)).toEqual({ isDeleted: true, invoiceId: null });
    await carries(id, 100, []);
  });
  it("control: a charge is removed once; a billed one is not", async () => {
    const id = await metered();
    const c = await waiting();
    expect(await remove(c.id)()).toEqual({ status: 200, body: { success: true, message: "Service bill removed" } });
    expect(await remove(c.id)()).toEqual({ status: 404, body: { success: false, error: "Service bill not found" } });
    const again = await waiting();
    await attach(id)();
    expect(await remove(again.id)()).toEqual(ON_INVOICE);
    await carries(id, 130, [30]);
  });
  it("a Utility Charge recorded as its Invoice is cancelled: the Invoice stays CANCELLED, the charge is billed on its own", async () => {
    const id = await metered();
    await meet("charge-vs-cancel", () => cancel(id), reading("WATER", 10));
    expect(await invoice(id)).toEqual({ status: "CANCELLED", totalAmount: 100, paidAmount: 0, balance: 0 });
    expect((await live()).map((i) => [i.isUtilityOnly, i.totalAmount])).toEqual([[true, 20]]);
  });
  it("control: the same charges one after the other", async () => {
    const id = await metered();
    await waiting();
    await reading("WATER", 10)();
    await reading("ELECTRICITY", 20)();
    await attach(id)();
    await attach(id)();
    await carries(id, 190, [20, 30, 40]);
  });
}
