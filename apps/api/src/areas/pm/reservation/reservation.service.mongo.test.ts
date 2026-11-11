import { spawnSync } from "child_process";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

/**
 * The Reservation service, AND the Lease service's hold and minimum-term checks, against a REAL
 * local mongod (synthetic data only): real transactions, the real unique postingKey index, real
 * write conflicts. By pattern of deal.service.mongo.test.ts. Runs only when TIER2_INDEX_TEST_URL is
 * set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27243/?replicaSet=rs0&directConnection=true npx vitest run src/areas/pm/reservation/reservation.service.mongo.test.ts
 * It uses its own database (b14_pm_reservation_test): `prisma db push` once, then every collection
 * is emptied before each case.
 *
 * The Lease service uses the global client, so `@/lib/prisma` is a proxy onto this test's client
 * (as pm-routes-characterisation.test.ts does), and the hold is proven on the real Lease writer.
 */
const h = vi.hoisted(() => ({ client: null as unknown as import("@prisma/client").PrismaClient }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.client as unknown as Record<string | symbol, unknown>)[p] }) }));

import { getLedgerTotals } from "@/services/books/books.service";
import { assertLeaseUpdateAllowed, runCreateLeaseTransaction } from "@/services/lease.service";
import { LeaseMinimumError } from "@/areas/pm/lease-minimum/lease-minimum-rules";
import { applyPartialUniqueIndexes, RESERVATION_HELD_INDEX, type RunCommand } from "@/lib/partial-unique-indexes";
import { createReservation, getReservation, refundReservation, type PmDb } from "./reservation.service";
import { IllegalReservationTransition, ReservationRuleError, UnitHeldByReservation } from "./reservation-rules";

const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b14_pm_reservation_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);
const day = (d: string) => new Date(`${d}T09:00:00Z`);
const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const now = day("2026-11-07");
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
      data: { name: "Hamar Homes", businessType: "PROPERTY_MANAGEMENT", phone: "+252610000000", email: "pm-test@example.invalid", country: "SO", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu" },
    });
    C = company.id;
    await prisma.booksSettings.create({ data: { companyId: C, booksStartDate: day("2026-10-01") } });
    bank = (await prisma.account.create({ data: { companyId: C, name: "Salaam Bank", balance: 1000 } })).id;
    building = (await prisma.building.create({ data: { companyId: C, name: "Waberi Heights" } as never })).id;
    unit = (await prisma.unit.create({ data: { companyId: C, buildingId: building, unitNumber: "305", floorNumber: 3 } })).id;
    p1 = (await prisma.person.create({ data: { companyId: C, name: "Ayaan Prospect", origin: "BACKFILL_TENANT" } })).id;
    p2 = (await prisma.person.create({ data: { companyId: C, name: "Hodan Other", origin: "BACKFILL_TENANT" } })).id;
    t1 = (await prisma.tenant.create({ data: { companyId: C, personId: p1, displayName: "Ayaan Prospect" } as never })).id;
    t2 = (await prisma.tenant.create({ data: { companyId: C, personId: p2, displayName: "Hodan Other" } as never })).id;
  }, 120_000);

  const by = () => ({ companyId: C, byUserId: null, now });
  const reserved = (depositMinor = 50_000, holdUntil = "2026-11-30") =>
    createReservation({ ...by(), unitId: unit, personId: p1, holdUntil, depositMinor, moneyAccountId: bank, occurredAt: day("2026-11-07") }, db);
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
  const leaseFor = (tenantId: string, startDate: string, endDate: string | null = "2027-11-30") =>
    runCreateLeaseTransaction({
      companyId: C,
      unitId: unit,
      data: { startDate: utc(startDate), endDate: endDate ? utc(endDate) : null, rentAmount: 550, tenants: [{ tenantId, role: "PRIMARY" }] } as never,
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
    await expect(createReservation({ ...by(), unitId: unit, personId: p2, holdUntil: "2026-12-15", depositMinor: 10_000, moneyAccountId: bank }, db)).rejects.toBeInstanceOf(UnitHeldByReservation);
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
      createReservation({ ...by(), unitId: unit, personId: p2, holdUntil: "2026-12-15", depositMinor: 20_000, moneyAccountId: bank }, db),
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
      prisma.reservation.create({ data: { companyId: C, unitId: unit, personId: p2, state: "HELD", holdUntil: utc("2026-12-15"), depositMinor: 1, currency: "USD", depositAccountId: bank, depositReceivedAt: now, stateChangedAt: now } }),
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
    await prisma.companySettings.create({ data: { companyId: C, minimumLeaseLength: 6, minimumLeaseUnit: "MONTHS" } });
    const other = (await prisma.unit.create({ data: { companyId: C, buildingId: building, unitNumber: "306", floorNumber: 3 } })).id;
    const on306 = (start: string, end: string | null) =>
      runCreateLeaseTransaction({ companyId: C, unitId: other, data: { startDate: utc(start), endDate: end ? utc(end) : null, rentAmount: 550, tenants: [{ tenantId: t2, role: "PRIMARY" }] } as never });
    await expect(on306("2026-12-01", "2027-05-30")).rejects.toThrow("minimum of 6 months");
    expect((await on306("2026-12-01", null)).status).toBe("PENDING"); // open-ended: nothing to check
  });
});
