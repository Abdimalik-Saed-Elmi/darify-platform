import { afterAll, describe, expect, it, vi } from "vitest";

/**
 * The hold as the REAL Lease writers apply it (brief 14 D, R10-D2; ledger review F1 and tests 2, 5),
 * on the in-memory client. The Lease service uses the global client, so `@/lib/prisma` is a proxy
 * onto this file's FakePrisma (as pm-routes-characterisation.test.ts does). Covered: a new Lease, a
 * Lease moved onto a held Unit, a swap that lands one on a held Unit, and the update path (going
 * ACTIVE, a moved start, and the minimum term on a date change).
 *
 * Brief 15 C (R10-R1 (a)): the hold covers holdFrom (the move-in date) to holdUntil, a Lease covers its
 * start to `moveOutDate ?? endDate` (open-ended for ever), and they are refused when they share a day.
 * So a sitting tenant's Lease that ends before the move-in date lets the Unit be reserved, and the
 * sitting tenant cannot extend (or open-end) the Lease over the live hold. R10-R3 (a): every Lease
 * writer writes the Unit's letting guard.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { assertLeaseUpdateAllowed, changeLeaseUnit, runCreateLeaseTransaction, swapLeaseUnits, withLeasePartiesChange } from "@/services/lease.service";
import { addLeaseTenant, deleteLeaseTenant, updateLeaseTenant } from "@/controller/admin/lease/LeaseTenantController";
import { LeaseMinimumError } from "@/business/pm/lease-minimum/lease-minimum-rules";
import { createReservation, type PmDb } from "./reservation.service";
import { UnitHeldByReservation, UnitLetOnHoldDates } from "./reservation-rules";

const C = "c0000000000000000000000c";
const BUILDING = "b00000000000000000000001";
const HELD_UNIT = "a00000000000000000000001";
const OTHER_UNIT = "a00000000000000000000002";
const THIRD_UNIT = "a00000000000000000000003";
const P1 = "d00000000000000000000001";
const P2 = "d00000000000000000000002";
const P3 = "d00000000000000000000003";
const T1 = "e10000000000000000000001";
const T2 = "e10000000000000000000002";
const T3 = "e10000000000000000000003";
const BANK = "e00000000000000000000001";
const L_OTHER = "f10000000000000000000001";
const L_THIRD = "f10000000000000000000002";
const L_PENDING = "f10000000000000000000003";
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

function setup() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  fake.seed("company", { id: C, currency: "USD", name: "Hamar Homes", timezone: "Africa/Mogadishu" });
  fake.seed("booksSettings", { companyId: C, booksStartDate: utc("2026-10-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  fake.seed("account", { id: BANK, companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  fake.seed("building", { id: BUILDING, companyId: C, name: "Waberi Heights", isDeleted: false });
  for (const [id, n] of [[HELD_UNIT, "305"], [OTHER_UNIT, "306"], [THIRD_UNIT, "307"]] as const) {
    fake.seed("unit", { id, companyId: C, buildingId: BUILDING, unitNumber: n, floorNumber: 3, isDeleted: false });
    fake.seed("rentalProfile", { companyId: C, unitId: id, status: "AVAILABLE" });
  }
  for (const [p, t, name] of [[P1, T1, "Ayaan Prospect"], [P2, T2, "Hodan Other"], [P3, T3, "Cali Third"]] as const) {
    fake.seed("person", { id: p, companyId: C, name, origin: "BACKFILL_TENANT", isDeleted: false });
    fake.seed("tenant", { id: t, companyId: C, personId: p, displayName: name, isActive: true, isDeleted: false });
  }
  // ACTIVE leases elsewhere: Hodan on 306, Cali on 307; and Hodan's PENDING lease on the held Unit, made before the hold.
  const lease = (id: string, unitId: string, tenantId: string, status: string, startDate: string) => {
    fake.seed("lease", { id, companyId: C, unitId, startDate: utc(startDate), endDate: utc("2027-10-31"), rentAmount: 500, status, occupantType: "TENANT", isDeleted: false, isArchived: false, isHistorical: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
    fake.seed("leaseTenant", { companyId: C, leaseId: id, tenantId, role: "PRIMARY", isActive: true, isDeleted: false });
  };
  lease(L_OTHER, OTHER_UNIT, T2, "ACTIVE", "2026-01-01");
  lease(L_THIRD, THIRD_UNIT, T3, "ACTIVE", "2026-01-01");
  lease(L_PENDING, HELD_UNIT, T2, "PENDING", "2026-11-15");
  return fake;
}

const hold = (fake: FakePrisma, holdUntil = "2026-11-30", holdFrom = "2026-11-07", unitId = HELD_UNIT) =>
  createReservation({ companyId: C, byUserId: null, now, unitId, personId: P1, holdFrom, holdUntil, depositMinor: 50_000, moneyAccountId: BANK }, fake.asGlobalClient as unknown as PmDb);

const newLease = (tenantId: string, startDate: string, endDate: string | null = "2027-11-30") =>
  runCreateLeaseTransaction({ companyId: C, unitId: HELD_UNIT, data: { startDate: utc(startDate), endDate: endDate ? utc(endDate) : null, rentAmount: 550, tenants: [{ tenantId, role: "PRIMARY" }] } as never });

describe("a new Lease on a held Unit", () => {
  it("is refused for anyone but the reserving person, on the held dates; allowed for them, and for anyone after the hold", async () => {
    const fake = setup();
    await hold(fake);
    await expect(newLease(T3, "2026-11-20")).rejects.toBeInstanceOf(UnitHeldByReservation);
    await expect(newLease(T3, "2026-11-20")).rejects.toThrow("reserved for someone else from 2026-11-07 until 2026-11-30");
    expect(fake.all("lease").filter((l) => l.unitId === HELD_UNIT)).toHaveLength(1); // only the pre-existing PENDING one
    expect((await newLease(T1, "2026-11-20")).status).toBe("PENDING");
    expect((await newLease(T3, "2026-12-01")).status).toBe("PENDING");
    // R10-R3 (a): every Lease writer wrote the Unit's letting guard, one document per Unit
    expect(fake.all("unitLettingGuard").filter((g) => g.id === HELD_UNIT)).toEqual([expect.objectContaining({ companyId: C, version: expect.any(Number) })]);
    expect(fake.all("unitLettingGuard").find((g) => g.id === HELD_UNIT)!.version as number).toBeGreaterThanOrEqual(3);
  });

  it("R10-R1 (a): another person's lease that ENDS before the move-in date is not refused; one that runs into it is", async () => {
    const fake = setup();
    await hold(fake, "2026-12-31", "2026-12-15");
    // a short letting that ends the day before the move-in date
    expect((await newLease(T3, "2026-11-10", "2026-12-14")).status).toBe("PENDING");
    // the same letting a day longer, or open-ended, lands on the held days
    await expect(newLease(T3, "2026-11-10", "2026-12-15")).rejects.toBeInstanceOf(UnitHeldByReservation);
    await expect(newLease(T3, "2026-11-10", null)).rejects.toThrow("reserved for someone else from 2026-12-15 until 2026-12-31");
  });
  it("a PENDING Lease on the Unit does not block the reservation (R10-D1 (a)), and still holds nothing", async () => {
    const fake = setup();
    const r = await hold(fake);
    expect(r.state).toBe("HELD");
    expect(fake.all("lease").find((l) => l.id === L_PENDING)).toMatchObject({ status: "PENDING" });
  });
});

describe("a Lease moved onto a held Unit (ledger review, test 2)", () => {
  it("change-unit is refused while the hold is live, and allowed once it has lapsed", async () => {
    const fake = setup();
    await hold(fake);
    await expect(changeLeaseUnit({ companyId: C, leaseId: L_OTHER, newUnitId: HELD_UNIT })).rejects.toBeInstanceOf(UnitHeldByReservation);
    expect(fake.all("lease").find((l) => l.id === L_OTHER)).toMatchObject({ unitId: OTHER_UNIT });
    // the reserving person's own lease may move onto the Unit
    const own = await newLease(T1, "2026-11-20");
    expect(own.unitId).toBe(HELD_UNIT);
  });
  it("a swap that lands another person's Lease on the held Unit is refused, and neither Lease moves", async () => {
    const fake = setup();
    await hold(fake);
    // Cali's ACTIVE lease onto the held Unit would need an ACTIVE lease there to swap with: make Ayaan's (the reserving person) ACTIVE on it.
    const own = await newLease(T1, "2026-11-20");
    await fake.asGlobalClient.lease.update({ where: { id: own.id }, data: { status: "ACTIVE" } });
    await expect(swapLeaseUnits({ companyId: C, leaseIdA: own.id, leaseIdB: L_THIRD })).rejects.toBeInstanceOf(UnitHeldByReservation);
    expect(fake.all("lease").find((l) => l.id === own.id)).toMatchObject({ unitId: HELD_UNIT });
    expect(fake.all("lease").find((l) => l.id === L_THIRD)).toMatchObject({ unitId: THIRD_UNIT });
  });
});

describe("the update path (ledger review F1 and test 5)", () => {
  const pending = () => ({ id: L_PENDING, unitId: HELD_UNIT, startDate: utc("2026-11-15"), endDate: utc("2027-10-31") as Date | null, status: "PENDING", occupantType: "TENANT" });
  const db = () => h.db.asGlobalClient as never;

  it("another person's PENDING Lease on the held dates cannot go ACTIVE, and cannot move its start into them", async () => {
    const fake = setup();
    await hold(fake);
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { status: "ACTIVE" }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: { ...pending(), startDate: utc("2026-12-01") }, body: { startDate: utc("2026-11-20") }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
    // moving the start past the hold is fine, and so is going ACTIVE from a start after the hold
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { startDate: utc("2026-12-01") }, now })).resolves.toBeUndefined();
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: { ...pending(), startDate: utc("2026-12-01") }, body: { status: "ACTIVE" }, now })).resolves.toBeUndefined();
    // the reserving person's own PENDING lease may go ACTIVE on the held dates
    const own = await newLease(T1, "2026-11-20");
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: { ...pending(), id: own.id, startDate: own.startDate }, body: { status: "ACTIVE" }, now })).resolves.toBeUndefined();
    // the parties may be named in the same update: naming the reserving person makes it theirs
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { status: "ACTIVE", tenants: [{ tenantId: T1 }] }, now })).resolves.toBeUndefined();
    // brief 15 C (R10-R1 (a)): moving the END is a hold matter too; this lease runs over the held days
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { endDate: utc("2027-12-31") }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
    // an update that neither activates, moves a date nor changes the parties is not a hold matter
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: {}, now })).resolves.toBeUndefined();
    // ledger review F1: a change of the occupant type is a change of parties, checked like a date move
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { occupantType: "TENANT" }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
    // and a lease being ended is never refused by a hold
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { status: "CANCELLED", endDate: utc("2027-12-31") }, now })).resolves.toBeUndefined();
  });

  it("R10-R1 (a): the sitting tenant cannot extend the end date (nor open-end the lease) over a live hold", async () => {
    const fake = setup();
    // Hodan's ACTIVE lease on 306 ends 2027-10-31; the Unit is reserved for Ayaan from 2027-11-01.
    await expect(hold(fake, "2027-11-30", "2027-10-31", OTHER_UNIT)).rejects.toBeInstanceOf(UnitLetOnHoldDates);
    await expect(hold(fake, "2027-11-30", "2027-10-31", OTHER_UNIT)).rejects.toThrow("The unit is let until 2027-10-31");
    expect((await hold(fake, "2027-11-30", "2027-11-01", OTHER_UNIT)).state).toBe("HELD");
    const sitting = { id: L_OTHER, unitId: OTHER_UNIT, startDate: utc("2026-01-01"), endDate: utc("2027-10-31") as Date | null, moveOutDate: null, status: "ACTIVE", occupantType: "TENANT" };
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: sitting, body: { endDate: utc("2027-11-15") }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: sitting, body: { endDate: null }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
    // inside the transaction too, where it also writes the Unit's guard
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: sitting, body: { endDate: utc("2027-11-15") }, now, inTransaction: true })).rejects.toBeInstanceOf(UnitHeldByReservation);
    // shortening, or moving out earlier, is fine; so is an extension that stops before the move-in date
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: sitting, body: { endDate: utc("2027-09-30") }, now })).resolves.toBeUndefined();
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: { ...sitting, endDate: utc("2027-09-30") }, body: { endDate: utc("2027-10-31") }, now })).resolves.toBeUndefined();
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: { ...sitting, endDate: null }, body: { moveOutDate: utc("2027-10-15") }, now })).resolves.toBeUndefined();
    // an open-ended lease with a move-out date that runs into the hold is refused
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: { ...sitting, endDate: null }, body: { moveOutDate: utc("2027-11-05") }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
  });

  it("a date change is a new term, checked against the minimum; a Lease being ended is not", async () => {
    setup();
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { endDate: utc("2026-11-30") }, now })).rejects.toBeInstanceOf(LeaseMinimumError);
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { endDate: utc("2026-11-30") }, now })).rejects.toThrow("minimum of 1 month");
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { endDate: utc("2026-12-14") }, now })).resolves.toBeUndefined();
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { status: "TERMINATED", endDate: utc("2026-11-30") }, now })).resolves.toBeUndefined();
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { status: "ACTIVE" }, now })).resolves.toBeUndefined(); // no dates set: never re-checked
    // the setting is read from CompanySettings
    h.db.seed("companySettings", { companyId: C, minimumLeaseLength: 6 });
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { endDate: utc("2027-05-13") }, now })).rejects.toThrow("minimum of 6 months");
    await expect(assertLeaseUpdateAllowed(db(), { companyId: C, lease: pending(), body: { endDate: utc("2027-05-14") }, now })).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------- brief 15 C, ledger review

const guardVersion = (unitId: string) => (h.db.all("unitLettingGuard").find((g) => g.id === unitId)?.version as number | undefined) ?? 0;
type Res = { statusCode: number; body: { success?: boolean; error?: unknown } };
function res(): Res & { status(c: number): Res; json(b: unknown): Res } {
  const r = { statusCode: 200, body: {} as Res["body"] } as Res & { status(c: number): Res; json(b: unknown): Res };
  r.status = (c: number) => ((r.statusCode = c), r);
  r.json = (b: unknown) => ((r.body = b as Res["body"]), r);
  return r;
}
const user = { id: "f00000000000000000000001", email: "staff@example.invalid", role: "ADMIN", companyId: C };
const call = async (handler: (req: never, res: never) => Promise<unknown>, req: Record<string, unknown>) => {
  const out = res();
  await handler({ user, params: {}, body: {}, ...req } as never, out as never);
  return out;
};

describe("R10-R3 (a): every Lease writer writes the Unit's letting guard (ledger review test 1)", () => {
  const pending = () => ({ id: L_PENDING, unitId: HELD_UNIT, startDate: utc("2026-11-15"), endDate: utc("2027-10-31") as Date | null, status: "PENDING", occupantType: "TENANT" });

  it("an update that moves a date writes it inside its transaction", async () => {
    setup();
    await assertLeaseUpdateAllowed(h.db.asGlobalClient as never, { companyId: C, lease: pending(), body: { endDate: utc("2027-12-31") }, now }); // outside: makes sure it exists
    const before = guardVersion(HELD_UNIT);
    await assertLeaseUpdateAllowed(h.db.asGlobalClient as never, { companyId: C, lease: pending(), body: { endDate: utc("2027-12-31") }, now, inTransaction: true });
    expect(guardVersion(HELD_UNIT)).toBe(before + 1);
  });

  it("change-unit writes the destination Unit's guard; a swap writes both Units'", async () => {
    setup();
    await changeLeaseUnit({ companyId: C, leaseId: L_OTHER, newUnitId: HELD_UNIT });
    expect(guardVersion(HELD_UNIT)).toBe(1);
    const fake = setup();
    await swapLeaseUnits({ companyId: C, leaseIdA: L_OTHER, leaseIdB: L_THIRD });
    expect([guardVersion(OTHER_UNIT), guardVersion(THIRD_UNIT)]).toEqual([1, 1]);
    expect(fake.all("lease").find((l) => l.id === L_OTHER)).toMatchObject({ unitId: THIRD_UNIT });
  });

  it("adding, updating and removing a Lease's tenant each write it (LeaseTenantController)", async () => {
    setup();
    const added = await call(addLeaseTenant, { params: { leaseId: L_PENDING }, body: { tenantId: T3 } });
    expect(added.statusCode).toBe(201);
    expect(guardVersion(HELD_UNIT)).toBe(1);
    const row = h.db.all("leaseTenant").find((t) => t.leaseId === L_PENDING && t.tenantId === T3)!;
    expect((await call(updateLeaseTenant, { params: { leaseTenantId: row.id }, body: { isActive: true } })).statusCode).toBe(200);
    expect(guardVersion(HELD_UNIT)).toBe(2);
    expect((await call(deleteLeaseTenant, { params: { leaseTenantId: row.id } })).statusCode).toBe(200);
    expect(guardVersion(HELD_UNIT)).toBe(3);
  });
});

describe("ledger review F1: a change of a Lease's parties meets the hold", () => {
  /** The reserving person's own Lease on the held days: Cali PRIMARY, Ayaan (the reserving person) a co-tenant. */
  async function ownLeaseWithCoTenant() {
    const fake = setup();
    await hold(fake);
    const own = await runCreateLeaseTransaction({
      companyId: C,
      unitId: HELD_UNIT,
      data: { startDate: utc("2026-11-20"), endDate: utc("2027-11-30"), rentAmount: 550, tenants: [{ tenantId: T3, role: "PRIMARY" }, { tenantId: T1, role: "CO_TENANT" }] } as never,
    });
    return { fake, own };
  }

  it("re-review RR2: the hold is checked against the Lease as its transaction reads it, not a read taken before", async () => {
    const fake = setup();
    await hold(fake);
    // the read before the transaction is stale (as if another writer moved the dates since): it says the
    // PENDING Lease starts after the hold; the stored Lease runs over the held days
    vi.spyOn(fake.asGlobalClient.lease, "findFirst").mockResolvedValueOnce({
      id: L_PENDING, unitId: HELD_UNIT, startDate: utc("2027-01-01"), endDate: utc("2027-12-31"), moveOutDate: null, status: "PENDING", occupantType: "TENANT",
    } as never);
    await expect(
      withLeasePartiesChange({ companyId: C, leaseId: L_PENDING, now }, (db) => db.leaseTenant.create({ data: { leaseId: L_PENDING, tenantId: T3, role: "CO_TENANT" } })),
    ).rejects.toBeInstanceOf(UnitHeldByReservation);
    expect(fake.all("leaseTenant").filter((t) => t.leaseId === L_PENDING && t.tenantId === T3)).toHaveLength(0);
  });

  it("removing the reserving person from their own Lease on the held days is refused, and nothing changes", async () => {
    const { fake, own } = await ownLeaseWithCoTenant();
    const ayaan = fake.all("leaseTenant").find((t) => t.leaseId === own.id && t.tenantId === T1)!;
    const out = await call(deleteLeaseTenant, { params: { leaseTenantId: ayaan.id } });
    expect(out.statusCode).toBe(400);
    expect(out.body.error).toMatch(/reserved for someone else from 2026-11-07 until 2026-11-30/);
    expect(fake.all("leaseTenant").find((t) => t.id === ayaan.id)).toMatchObject({ isDeleted: false });
    // the service refuses it however it is written, and rolls the change back
    await expect(
      withLeasePartiesChange({ companyId: C, leaseId: own.id, now }, (db) => db.leaseTenant.updateMany({ where: { leaseId: own.id, tenantId: T1 }, data: { isDeleted: true } })),
    ).rejects.toBeInstanceOf(UnitHeldByReservation);
    expect(fake.all("leaseTenant").find((t) => t.id === ayaan.id)).toMatchObject({ isDeleted: false });
    // adding someone to it is fine: the reserving person is still a party
    expect((await call(addLeaseTenant, { params: { leaseId: own.id }, body: { tenantId: T2 } })).statusCode).toBe(201);
  });

  it("an update that changes only the tenants is checked with the new parties", async () => {
    const { own } = await ownLeaseWithCoTenant();
    const lease = { id: own.id, unitId: HELD_UNIT, startDate: own.startDate, endDate: own.endDate, status: "PENDING", occupantType: "TENANT" };
    await expect(assertLeaseUpdateAllowed(h.db.asGlobalClient as never, { companyId: C, lease, body: { tenants: [{ tenantId: T3 }] }, now })).rejects.toBeInstanceOf(UnitHeldByReservation);
    await expect(assertLeaseUpdateAllowed(h.db.asGlobalClient as never, { companyId: C, lease, body: { tenants: [{ tenantId: T3 }, { tenantId: T1 }] }, now })).resolves.toBeUndefined();
  });
});
