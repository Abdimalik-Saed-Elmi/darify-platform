import { spawnSync } from "child_process";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

/**
 * The Reservation service, AND the Lease service's hold and minimum-term checks, against a REAL
 * local mongod (synthetic data only): real transactions, the real unique postingKey index, real
 * write conflicts. By pattern of deal.service.mongo.test.ts. Runs only when TIER2_INDEX_TEST_URL is
 * set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27243/?replicaSet=rs0&directConnection=true npx vitest run src/business/pm/reservation/reservation.service.mongo.test.ts
 * It uses its own database (b14_pm_reservation_test): `prisma db push` once, then every collection
 * is emptied before each case.
 *
 * The Lease service uses the global client, so `@/lib/prisma` is a proxy onto this test's client
 * (as pm-routes-characterisation.test.ts does), and the hold is proven on the real Lease writer.
 *
 * Brief 15 C adds, on real MongoDB: the index built as production builds it and its exclusions
 * (R10-R2), the reservation-vs-lease race closed by the per-Unit letting guard (R10-R3), the
 * conversion's one transfer (R10-R4, R5) and the forfeit to the owners' pooled liability (R10-R6).
 */
const h = vi.hoisted(() => ({ client: null as unknown as import("@prisma/client").PrismaClient }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.client as unknown as Record<string | symbol, unknown>)[p] }) }));

import { getLedgerTotals } from "@/services/books/books.service";
import { assertLeaseUpdateAllowed, runCreateLeaseTransaction } from "@/services/lease.service";
import { LeaseMinimumError } from "@/business/pm/lease-minimum/lease-minimum-rules";
import { applyPartialUniqueIndexes, RESERVATION_HELD_INDEX, type RunCommand } from "@/lib/partial-unique-indexes";
import { convertReservation, createReservation, forfeitReservation, getReservation, refundReservation, type PmDb } from "./reservation.service";
import { IllegalReservationTransition, ReservationRuleError, UnitHeldByReservation } from "./reservation-rules";
import { claimUnitLetting, ensureUnitLettingGuard } from "./unit-letting-guard";
import { securityDepositHeld } from "@/services/financial/deposit-settlement.service";
import { cancelPaymentInBooks } from "@/services/financial/rent-postings.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// As src/index.ts does: the rent books read the modules through the books' ports (the conversion's Payment).
registerBooksModulePorts();

const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b14_pm_reservation_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);
const day = (d: string) => new Date(`${d}T09:00:00Z`);
const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const now = day("2026-11-07");

/*
 * THE WALL CLOCK IS PINNED TO THE FIXTURE'S OWN `now`. The hold runs 2026-11-07..30 and the lease
 * writer (`runCreateLeaseTransaction` -> assertUnitNotHeldForOthers) has no `now` input, so it
 * reads the real clock - and on 1 December 2026 the hold read as lapsed and six refusals became
 * allowances (CI run 46619478351), on code that had not changed since the file last ran green.
 * Only `Date` is faked: timers stay real, so the driver's heartbeats and timeouts are untouched.
 */
vi.useFakeTimers({ toFake: ["Date"] });
// setSystemTime rather than the `now` option: it moves the clock even when a fake is already
// installed (the `now` option is ignored on a second useFakeTimers), so this file's declared
// clock wins under any harness that pins Date before the file loads.
vi.setSystemTime(new Date("2026-11-07T12:00:00Z"));
afterAll(() => {
  vi.useRealTimers();
});
const r2 = (n: number) => Math.round(n * 100) / 100;

describe.skipIf(!local)("the PM Reservation service on a real mongod", () => {
  let prisma: PrismaClient;
  let db: PmDb;
  let C: string;
  let bank: string;
  let unit: string;
  let building: string;
  let p1: string;
  let p2: string;
  let t1: string;
  let t2: string;

  beforeAll(async () => {
    const root = path.resolve(__dirname, "..", "..", "..", "..");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: root,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DATABASE_URL: dbUrl() },
      encoding: "utf8",
      timeout: 600_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl() } } });
    await prisma.$connect();
    h.client = prisma;
    db = prisma as unknown as PmDb;
    // Ledger review F2: the native partial unique index (one HELD reservation per Unit), as production builds it.
    const run: RunCommand = (command) => prisma.$runCommandRaw(command as never);
    const out = await applyPartialUniqueIndexes(run, new Date("2026-01-01T00:00:00Z"), { indexes: [RESERVATION_HELD_INDEX] });
    if (!out.ok) throw new Error(`reservation index: ${out.reports.map((r) => `${r.state} ${r.detail}`).join("; ")}`);
  }, 600_000);
  afterAll(async () => {
    if (prisma) {
      await prisma.$runCommandRaw({ dropDatabase: 1 });
      await prisma.$disconnect();
    }
  });
  beforeEach(async () => {
    const { cursor } = (await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true })) as { cursor: { firstBatch: { name: string }[] } };
    for (const { name } of cursor.firstBatch) await prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] });
    const company = await prisma.company.create({
      data: { name: "Hamar Homes", phone: "+252610000000", email: "pm-test@example.invalid", country: "SO", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu" },
    });
    C = company.id;
    await prisma.booksSettings.create({ data: { companyId: C, booksStartDate: utc("2026-10-01") } });
    bank = (await prisma.account.create({ data: { companyId: C, name: "Salaam Bank", balance: 1000 } })).id;
    building = (await prisma.building.create({ data: { companyId: C, name: "Waberi Heights" } as never })).id;
    unit = (await prisma.unit.create({ data: { companyId: C, buildingId: building, unitNumber: "305", floorNumber: 3 } })).id;
    p1 = (await prisma.person.create({ data: { companyId: C, name: "Ayaan Prospect", origin: "BACKFILL_TENANT" } })).id;
    p2 = (await prisma.person.create({ data: { companyId: C, name: "Hodan Other", origin: "BACKFILL_TENANT" } })).id;
    t1 = (await prisma.tenant.create({ data: { companyId: C, personId: p1, displayName: "Ayaan Prospect" } as never })).id;
    t2 = (await prisma.tenant.create({ data: { companyId: C, personId: p2, displayName: "Hodan Other" } as never })).id;
  }, 120_000);

  const by = () => ({ companyId: C, byUserId: null, now });
  const reserved = (depositMinor = 50_000, holdUntil = "2026-11-30", holdFrom = "2026-11-07") =>
    createReservation({ ...by(), unitId: unit, personId: p1, holdFrom, holdUntil, depositMinor, moneyAccountId: bank, occurredAt: day("2026-11-07") }, db);
  const balances = async () => {
    const accounts = await prisma.ledgerAccount.findMany({ where: { companyId: C } });
    const totals = await getLedgerTotals(prisma, C);
    const out: Record<string, number> = {};
    for (const a of accounts) {
      const t = totals.get(a.id);
      if (t) out[a.name] = r2(a.kind === "ASSET" ? t.debit - t.credit : t.credit - t.debit);
    }
    return out;
  };
  const expectEveryEntryBalances = async () => {
    const entries = await prisma.journalEntry.findMany({ where: { companyId: C }, include: { lines: true }, orderBy: { createdAt: "asc" } });
    for (const e of entries) {
      const net = r2(e.lines.reduce((s, l) => s + l.debit - l.credit, 0));
      expect({ entry: e.sourceType, net }).toEqual({ entry: e.sourceType, net: 0 });
      expect(r2(e.lines.reduce((s, l) => s + l.debit, 0))).toBe(e.totalAmount);
    }
    const revenue = await prisma.journalLine.count({ where: { companyId: C, ledgerAccount: { kind: "REVENUE" } } });
    expect(revenue).toBe(0);
    return entries.map((e) => e.sourceType);
  };
  const leaseFor = (tenantId: string, startDate: string, endDate: string | null = "2027-11-30", status?: "ACTIVE") =>
    runCreateLeaseTransaction({
      companyId: C,
      unitId: unit,
      data: { startDate: utc(startDate), endDate: endDate ? utc(endDate) : null, rentAmount: 550, tenants: [{ tenantId, role: "PRIMARY" }], ...(status ? { status } : {}) } as never,
    });

  it("received then refunded: the deposit is a liability while held, every entry balances, nothing is income", async () => {
    const r = await reserved();
    expect(await balances()).toEqual({ "Cash & Bank": 500, "Holding Deposits Held": 500 });
    expect((await prisma.account.findUniqueOrThrow({ where: { id: bank } })).balance).toBe(1500);
    const refunded = await refundReservation({ ...by(), reservationId: r.id, note: "Ayaan changed her mind" }, db);
    expect(refunded).toMatchObject({ state: "REFUNDED", depositOutcome: "REFUNDED", version: 1 });
    expect(await balances()).toEqual({ "Cash & Bank": 0, "Holding Deposits Held": 0 });
    expect((await prisma.account.findUniqueOrThrow({ where: { id: bank } })).balance).toBe(1000);
    expect(await expectEveryEntryBalances()).toEqual(["HOLDING_DEPOSIT_RECEIVED", "HOLDING_DEPOSIT_REFUND"]);
    const view = await getReservation({ companyId: C, reservationId: r.id }, db);
    expect(view.events.map((e) => `${e.fromState}->${e.toState}`)).toEqual(["HELD->HELD", "HELD->REFUNDED"]);
    await expect(refundReservation({ ...by(), reservationId: r.id }, db)).rejects.toBeInstanceOf(IllegalReservationTransition);
  });

  it("two concurrent refunds of one reservation: one wins on real MongoDB, the deposit moves once", async () => {
    const r = await reserved();
    const results = await Promise.allSettled([refundReservation({ ...by(), reservationId: r.id }, db), refundReservation({ ...by(), reservationId: r.id }, db)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.reservationEvent.count({ where: { reservationId: r.id } })).toBe(2);
    expect(await expectEveryEntryBalances()).toHaveLength(2);
    expect((await balances())["Holding Deposits Held"]).toBe(0);
  });

  it("the real Lease writer: a live hold refuses another person's lease and a second reservation, allows the reserving person's lease, and lets go after the date", async () => {
    const r = await reserved();
    await expect(leaseFor(t2, "2026-11-15")).rejects.toBeInstanceOf(UnitHeldByReservation);
    await expect(createReservation({ ...by(), unitId: unit, personId: p2, holdFrom: "2026-11-07", holdUntil: "2026-12-15", depositMinor: 10_000, moneyAccountId: bank }, db)).rejects.toBeInstanceOf(UnitHeldByReservation);
    expect(await prisma.lease.count({ where: { unitId: unit } })).toBe(0);
    // the reserving person's own lease is made (PENDING, as every new Lease is); the reservation is untouched (conversion is R10-D6, not built)
    const own = await leaseFor(t1, "2026-12-01");
    expect(own).toMatchObject({ status: "PENDING", unitId: unit });
    expect((await getReservation({ companyId: C, reservationId: r.id }, db)).state).toBe("HELD");
    // another person's lease that starts after the hold-until day is not refused by the hold
    const after = await leaseFor(t2, "2026-12-01");
    expect(after.status).toBe("PENDING");
    // once refunded, the Unit is free on the held dates too
    await refundReservation({ ...by(), reservationId: r.id }, db);
    expect((await leaseFor(t2, "2026-11-15")).status).toBe("PENDING");
  });

  it("two reservations of one Unit at the same instant: the index lets one in, the other is refused as a rule, one deposit is held (ledger review F2)", async () => {
    const results = await Promise.allSettled([
      reserved(50_000),
      createReservation({ ...by(), unitId: unit, personId: p2, holdFrom: "2026-11-07", holdUntil: "2026-12-15", depositMinor: 20_000, moneyAccountId: bank }, db),
    ]);
    const won = results.filter((r) => r.status === "fulfilled");
    expect(won).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(ReservationRuleError);
    expect(await prisma.reservation.count({ where: { companyId: C, unitId: unit } })).toBe(1);
    expect(await prisma.reservationEvent.count({ where: { companyId: C } })).toBe(1);
    const held = (won[0] as PromiseFulfilledResult<{ depositMinor: number }>).value.depositMinor / 100;
    expect(await balances()).toEqual({ "Cash & Bank": held, "Holding Deposits Held": held });
    expect(await expectEveryEntryBalances()).toEqual(["HOLDING_DEPOSIT_RECEIVED"]);
    // a second HELD record cannot be written past the service either: the index is the last word
    await expect(
      prisma.reservation.create({ data: { companyId: C, unitId: unit, personId: p2, state: "HELD", holdFrom: utc("2026-12-01"), holdUntil: utc("2026-12-15"), depositMinor: 1, currency: "USD", depositAccountId: bank, depositReceivedAt: now, stateChangedAt: now } }),
    ).rejects.toThrow(/Unique constraint|E11000/);
  });

  it("the real Lease writer's update path: another person's PENDING lease cannot go ACTIVE, nor move its start, onto the held dates (ledger review F1)", async () => {
    await reserved();
    const pending = await leaseFor(t2, "2026-12-01");
    const lease = { id: pending.id, unitId: unit, startDate: pending.startDate, endDate: pending.endDate, status: pending.status, occupantType: pending.occupantType };
    await expect(assertLeaseUpdateAllowed(prisma, { companyId: C, lease, body: { startDate: utc("2026-11-20") }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
    const early = await prisma.lease.update({ where: { id: pending.id }, data: { startDate: utc("2026-11-20") } });
    await expect(assertLeaseUpdateAllowed(prisma, { companyId: C, lease: { ...lease, startDate: early.startDate }, body: { status: "ACTIVE" }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
    await expect(assertLeaseUpdateAllowed(prisma, { companyId: C, lease, body: { status: "ACTIVE" }, now })).resolves.toBeUndefined();
    await expect(assertLeaseUpdateAllowed(prisma, { companyId: C, lease, body: { endDate: utc("2026-12-15") }, now })).rejects.toBeInstanceOf(LeaseMinimumError);
  });

  it("the real Lease writer: the Company's minimum term, read from CompanySettings, on the dates only", async () => {
    await expect(leaseFor(t1, "2026-12-01", "2026-12-30")).rejects.toBeInstanceOf(LeaseMinimumError);
    expect((await leaseFor(t1, "2026-12-01", "2026-12-31")).status).toBe("PENDING");
    await prisma.companySettings.create({ data: { companyId: C, minimumLeaseLength: 6 } });
    const other = (await prisma.unit.create({ data: { companyId: C, buildingId: building, unitNumber: "306", floorNumber: 3 } })).id;
    const on306 = (start: string, end: string | null) =>
      runCreateLeaseTransaction({ companyId: C, unitId: other, data: { startDate: utc(start), endDate: end ? utc(end) : null, rentAmount: 550, tenants: [{ tenantId: t2, role: "PRIMARY" }] } as never });
    await expect(on306("2026-12-01", "2027-05-30")).rejects.toThrow("minimum of 6 months");
    expect((await on306("2026-12-01", null)).status).toBe("PENDING"); // open-ended: nothing to check
  });

  // ---------------------------------------------------------------- brief 15 C

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  /** A transaction that holds the Unit's letting guard open until `release()`, as a slow writer would. */
  function holdTheUnit(write: (tx: import("@prisma/client").Prisma.TransactionClient) => Promise<unknown>) {
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const inside = new Promise<void>((resolve) => (entered = resolve));
    const done = prisma.$transaction(
      async (tx) => {
        await claimUnitLetting(tx, C, unit);
        await write(tx);
        entered();
        await gate;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
    return { inside, release, done };
  }
  const settle = <T,>(p: Promise<T>) => p.then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e }));
  const heldRow = (personId: string, extra: Record<string, unknown> = {}) => ({
    companyId: C, unitId: unit, personId, state: "HELD" as const, holdFrom: utc("2026-11-07"), holdUntil: utc("2026-11-30"),
    depositMinor: 1, currency: "USD", depositAccountId: bank, depositReceivedAt: now, stateChangedAt: now, ...extra,
  });

  it("R10-R2: the index production builds (indexes-up's own list) is on pm_reservations, covers HELD only, and lets CONVERTED, FORFEITED and REFUNDED records sit beside a HELD one", async () => {
    const indexes = (await prisma.$runCommandRaw({ listIndexes: "pm_reservations" })) as { cursor: { firstBatch: { name: string; unique?: boolean; partialFilterExpression?: Record<string, unknown> }[] } };
    const built = indexes.cursor.firstBatch.find((i) => i.name === "Reservation_companyId_unitId_key");
    expect(built).toMatchObject({ unique: true });
    expect(built!.partialFilterExpression).toMatchObject({ state: "HELD" });
    await prisma.reservation.create({ data: heldRow(p1) });
    for (const state of ["CONVERTED", "FORFEITED", "REFUNDED", "CONVERTED"] as const) {
      await expect(prisma.reservation.create({ data: heldRow(p2, { state }) })).resolves.toBeTruthy();
    }
    await expect(prisma.reservation.create({ data: heldRow(p2) })).rejects.toThrow(/Unique constraint|E11000/);
    expect(await prisma.reservation.count({ where: { companyId: C, unitId: unit } })).toBe(5);
  });

  it("R10-R3: a Lease written while a reservation's transaction holds the Unit cannot commit beside it", async () => {
    await ensureUnitLettingGuard(prisma, C, unit);
    const open = holdTheUnit((tx) => tx.reservation.create({ data: heldRow(p1) }));
    await open.inside;
    // another person's lease on the held days, started while the reservation is not yet committed
    const lease = settle(leaseFor(t2, "2026-11-15"));
    await sleep(250);
    open.release();
    await open.done;
    const out = await lease;
    expect(out.ok).toBe(false);
    expect(await prisma.lease.count({ where: { companyId: C, unitId: unit } })).toBe(0);
    expect(await prisma.reservation.count({ where: { companyId: C, unitId: unit, state: "HELD" } })).toBe(1);
  });

  it("R10-R3: a reservation made while a Lease's transaction holds the Unit cannot commit beside the ACTIVE lease, and no money moves", async () => {
    await ensureUnitLettingGuard(prisma, C, unit);
    const open = holdTheUnit((tx) => tx.lease.create({ data: { companyId: C, unitId: unit, startDate: utc("2026-01-01"), endDate: utc("2027-12-31"), rentAmount: 500, status: "ACTIVE" } }));
    await open.inside;
    const reservation = settle(reserved());
    await sleep(250);
    open.release();
    await open.done;
    const out = await reservation;
    expect(out.ok).toBe(false);
    expect(await prisma.reservation.count({ where: { companyId: C, unitId: unit } })).toBe(0);
    expect((await prisma.account.findUniqueOrThrow({ where: { id: bank } })).balance).toBe(1000);
    expect(await prisma.journalEntry.count({ where: { companyId: C } })).toBe(0);
  });

  it("R10-R3: a reservation and an overlapping lease raced five times: never both", async () => {
    for (let i = 0; i < 5; i++) {
      await prisma.reservation.deleteMany({ where: { companyId: C } });
      await prisma.leaseTenant.deleteMany({});
      // when the lease won the previous round it wrote its rent schedules; they go before their Lease
      await prisma.rentSchedule.deleteMany({});
      await prisma.lease.deleteMany({ where: { companyId: C } });
      // an ACTIVE lease, so whichever commits first refuses the other (a PENDING lease would hold nothing)
      const [res, lease] = await Promise.all([settle(reserved(1_000)), settle(leaseFor(t2, "2026-11-15", "2027-11-30", "ACTIVE"))]);
      const held = await prisma.reservation.count({ where: { companyId: C, unitId: unit, state: "HELD" } });
      const leases = await prisma.lease.count({ where: { companyId: C, unitId: unit } });
      expect({ i, both: held > 0 && leases > 0 }).toEqual({ i, both: false });
      expect(res.ok || lease.ok).toBe(true);
    }
  });

  /** The reserving person's Lease with a 400.00 deposit, and its deposit Invoice (issued, unpaid). */
  async function leaseWithDepositInvoice(securityDeposit = 400) {
    const lease = await runCreateLeaseTransaction({
      companyId: C,
      unitId: unit,
      data: { startDate: utc("2026-12-01"), endDate: utc("2027-11-30"), rentAmount: 550, securityDeposit, tenants: [{ tenantId: t1, role: "PRIMARY" }] } as never,
    });
    const invoice = await prisma.invoice.create({
      data: {
        companyId: C, unitId: unit, buildingId: building, tenantId: t1, leaseId: lease.id, invoiceNumber: "INV-26-000001",
        totalAmount: securityDeposit, rentAmount: 0, securityDepositAmount: securityDeposit, includesSecurityDeposit: true,
        paidAmount: 0, balance: securityDeposit, status: "PENDING", dueDate: day("2026-12-01"), invoiceDate: day("2026-11-07"),
        periodStartDate: utc("2026-12-01"), periodEndDate: utc("2026-12-31"),
      } as never,
    });
    return { lease, invoice };
  }

  it("R10-R4/R5: Convert to lease on real MongoDB: one non-cash Payment (Dr 2070 / Cr Tenant Receivable), the excess refunded, the deposit held on the lease", async () => {
    const r = await reserved(50_000);
    const { lease, invoice } = await leaseWithDepositInvoice(400);
    const converted = await convertReservation({ ...by(), now: day("2026-11-25"), occurredAt: day("2026-11-25"), reservationId: r.id, leaseId: lease.id }, db);
    expect(converted).toMatchObject({ state: "CONVERTED", depositOutcome: "TRANSFERRED", transferredMinor: 40_000, convertedLeaseId: lease.id });
    const payments = await prisma.financialPayment.findMany({ where: { companyId: C } });
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ invoiceId: invoice.id, amount: 400, allocatedDeposit: 400, fromHoldingDeposit: true });
    // the transfer moved no cash; only the receipt (500 in) and the excess (100 out) did
    expect(await prisma.accountTransaction.count({ where: { referenceId: payments[0].id } })).toBe(0);
    expect((await prisma.account.findUniqueOrThrow({ where: { id: bank } })).balance).toBe(1400);
    expect(await balances()).toEqual({ "Cash & Bank": 400, "Holding Deposits Held": 0, "Security Deposits Held": 400, "Tenant Receivable": 0 });
    expect(await expectEveryEntryBalances()).toEqual(expect.arrayContaining(["HOLDING_DEPOSIT_RECEIVED", "INVOICE", "PAYMENT", "HOLDING_DEPOSIT_REFUND"]));
    expect(await securityDepositHeld(C, lease.id, prisma as never)).toBe(400);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).toMatchObject({ status: "PAID", balance: 0 });
    // once only: a second conversion is refused, and so is cancelling the transfer
    await expect(convertReservation({ ...by(), now: day("2026-11-25"), reservationId: r.id, leaseId: lease.id }, db)).rejects.toBeInstanceOf(IllegalReservationTransition);
    await expect(
      prisma.$transaction((tx) => cancelPaymentInBooks(tx, { companyId: C, payment: payments[0] as never, reason: "wrong" }), { timeout: 30_000 }),
    ).rejects.toThrow("cannot be cancelled");
    expect(await prisma.financialPayment.count({ where: { companyId: C, isDeleted: false } })).toBe(1);
  });

  it("R10-R4/R5: two concurrent conversions of one reservation: one wins, one Payment, the money moves once", async () => {
    const r = await reserved(40_000);
    const { lease } = await leaseWithDepositInvoice(400);
    const go = () => convertReservation({ ...by(), now: day("2026-11-25"), reservationId: r.id, leaseId: lease.id }, db);
    const results = await Promise.allSettled([go(), go()]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.financialPayment.count({ where: { companyId: C } })).toBe(1);
    expect(await balances()).toMatchObject({ "Holding Deposits Held": 0, "Security Deposits Held": 400 });
    expect(await prisma.reservationEvent.count({ where: { reservationId: r.id } })).toBe(2);
  });

  it("ledger review F2: a conversion racing a termination of its Lease cannot commit a transfer onto a Lease that ends", async () => {
    const r = await reserved(50_000);
    const { lease } = await leaseWithDepositInvoice(400);
    await prisma.lease.update({ where: { id: lease.id }, data: { status: "ACTIVE" } });
    // the termination's transaction, open: it writes the Lease (and, as termination does, not the Unit's guard)
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const inside = new Promise<void>((resolve) => (entered = resolve));
    const termination = prisma.$transaction(
      async (tx) => {
        await tx.lease.update({ where: { id: lease.id }, data: { status: "TERMINATED", endDate: utc("2026-11-24"), moveOutDate: utc("2026-11-24") } });
        entered();
        await gate;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
    await inside;
    const conversion = convertReservation({ ...by(), now: day("2026-11-25"), reservationId: r.id, leaseId: lease.id }, db).then(
      () => "converted",
      (e: unknown) => e,
    );
    await sleep(250);
    release();
    await termination;
    expect(await conversion).not.toBe("converted");
    expect(await prisma.financialPayment.count({ where: { companyId: C } })).toBe(0);
    expect(await prisma.reservation.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ state: "HELD" });
    expect((await balances())["Holding Deposits Held"]).toBe(500);
  });

  it("R10-R6: forfeit on real MongoDB: Dr 2070 / Cr Forfeited Holding Deposits, owed to owners; no cash, no income; the Owner on the date named", async () => {
    const owner = await prisma.user.create({ data: { email: "owner-pm-test@example.invalid", password: "not-a-login", name: "Abdi Owner", role: "PROPERTY_OWNER", companyId: C } as never });
    await prisma.ownership.create({ data: { companyId: C, unitId: unit, ownerId: owner.id, startDate: utc("2025-01-01"), isActive: true, ownerShare: 10_000 } as never });
    const r = await reserved(50_000);
    const forfeited = await forfeitReservation({ ...by(), reservationId: r.id, note: "walked away" }, db);
    expect(forfeited).toMatchObject({ state: "FORFEITED", depositOutcome: "FORFEITED" });
    expect(await balances()).toEqual({ "Cash & Bank": 500, "Holding Deposits Held": 0, "Forfeited Holding Deposits, owed to owners": 500 });
    expect((await prisma.account.findUniqueOrThrow({ where: { id: bank } })).balance).toBe(1500);
    expect(await expectEveryEntryBalances()).toEqual(["HOLDING_DEPOSIT_RECEIVED", "HOLDING_DEPOSIT_FORFEIT"]);
    expect(await prisma.ledgerAccount.findFirst({ where: { companyId: C, code: "2080" } })).toMatchObject({ kind: "LIABILITY", name: "Forfeited Holding Deposits, owed to owners" });
    const event = (await getReservation({ companyId: C, reservationId: r.id }, db)).events[1];
    expect(event.facts).toMatchObject({ effect: "FORFEIT", amountMinor: 50_000, owners: [expect.objectContaining({ ownerId: owner.id, ownerShare: 10_000 })] });
    // the index frees the Unit at once: FORFEITED is outside it
    expect((await createReservation({ ...by(), unitId: unit, personId: p2, holdFrom: "2026-11-07", holdUntil: "2026-12-15", depositMinor: 10_000, moneyAccountId: bank }, db)).state).toBe("HELD");
  });
});
