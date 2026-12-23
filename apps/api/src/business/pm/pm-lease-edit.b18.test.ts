import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 18 (the owner's ruling of 13 November 2026, closing ledger re-check N1):
 *
 *   "EDITING A LEASE'S DATES — refuse it when it would put the lease outside the unit's role, with its
 *    own ledger review. A rule with a hole where someone would naturally walk through is not a rule."
 *
 * THE RULE under test: an edit is refused only when it ADDS days to the Lease that lie outside its
 * Unit's Property Management role; each stretch of added days is judged by the one predicate, with
 * the one code, exactly as the days of a new Lease are. A Lease shortened, ended, or edited without
 * new days is never refused, even when it already lies outside the role.
 *
 * The world is Brief 17's (src/business/pm/pm-unit-scope.b17.test.ts): Dayax, ten flats, a Property
 * Management period from 10 August 2026, four roles (flats 7 to 10); flats 1 to 6 hold no role.
 * Waberi Heights is the CONTROL: no period, no role row. Sahra's ACTIVE lease is on flat 7, from
 * 1 September 2026 to 31 August 2027. Today is 13 November 2026.
 *
 * Written to FAIL on the parent (ef04a06: every edit below is accepted) and PASS after. FakePrisma
 * with the schema, the real service and the real handlers; only the global client is the fake. The
 * audit log and the utility billing of an ended Lease are not under test and are stubbed. Every name
 * and number is invented.
 *
 * NOTE: ids are 24 hex characters, the ones the fake hands out too, because some lookups refuse
 * anything else.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  /** Runs once, between an edit's checks before its transaction and the transaction itself. */
  betweenCheckAndTransaction: null as null | (() => void),
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/controller/global/audit/AuditLogController", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createAuditLog: async () => undefined,
}));
vi.mock("@/services/utility/utility-charge.service", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  billWaitingChargesIfLeaseEnded: async () => undefined,
}));
// The Unit's letting guard is ensured at the end of an edit's checks before its transaction: the one
// place a test can change the world between the two (ledger review F7, the inside re-check), as
// src/business/pm/pm-unit-scope.b17.test.ts does for a new Lease.
vi.mock("@/business/pm/reservation/unit-letting-guard", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/business/pm/reservation/unit-letting-guard")>();
  return {
    ...real,
    ensureUnitLettingGuard: async (...args: Parameters<typeof real.ensureUnitLettingGuard>) => {
      await real.ensureUnitLettingGuard(...args);
      const hook = h.betweenCheckAndTransaction;
      h.betweenCheckAndTransaction = null;
      hook?.();
    },
  };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { assertLeaseUpdateAllowed, changeLeaseUnit, leaseDaysAdded, runCreateLeaseTransaction, swapLeaseUnits } from "@/services/lease.service";
import { swapLeaseUnitsHandler, updateLease } from "@/controller/admin/lease/LeaseController";
import { UNIT_NOT_IN_PROPERTY_MANAGEMENT } from "./pm-unit-scope";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const DAYAX = hex(0xb1);
const WABERI = hex(0xb2);
const ATTACHMENT = hex(0xa77);
const flat = (n: number) => hex(0x100 + n); // Dayax flats 1 to 10
const W1 = hex(0x201);
const ZAHRA = hex(0x0a3);
const MARYAN = hex(0x0a5);
const ADMIN = hex(0xad);
const HASSAN = hex(0xae);
const P_AYAAN = hex(0xd01);
const T_AYAAN = hex(0x7e1);
const P_SITTING = hex(0xd02);
const T_SITTING = hex(0x7e2);
const P_THIRD = hex(0xd03);
const T_THIRD = hex(0x7e3);
const L_FLAT7 = hex(0xf07);
const L_FLAT8 = hex(0xf08);
const L_FLAT2 = hex(0xf02);
const L_W1 = hex(0xf21);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-11-13T09:00:00Z");
const ATTACHED_FROM = D("2026-08-10");

const EDIT_REFUSED = (unitNumber: string) =>
  `Unit ${unitNumber} is not in Property Management for the days this change would add to the lease, so the lease cannot be changed to run on them. ` +
  `Add the unit to Property Management on its building's page for those days first. Nothing was changed.`;

const role = (n: number) => h.db.all("rentalUnit").find((r) => r.unitId === flat(n))!;
const leaseRow = (id = L_FLAT7) => h.db.all("lease").find((l) => l.id === id)!;
const iso = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : d === null || d === undefined ? null : String(d));

function seedLease(id: string, unitId: string, tenantId: string, startDate: string, endDate: string | null, status = "ACTIVE") {
  h.db.seed("lease", { id, companyId: C, unitId, startDate: D(startDate), endDate: endDate ? D(endDate) : null, rentAmount: 400, status, occupantType: "TENANT", isDeleted: false, isArchived: false, isHistorical: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
  h.db.seed("leaseTenant", { companyId: C, leaseId: id, tenantId, role: "PRIMARY", isActive: true, isDeleted: false });
}

function world() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  h.betweenCheckAndTransaction = null;
  // Ids the fake hands out are ObjectId-shaped, clear of the ones seeded by name below.
  let seq = 0x900000;
  fake.nextId = () => (++seq).toString(16).padStart(24, "0");
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  fake.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ahmed", email: "ahmed@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("user", { id: HASSAN, companyId: C, role: "MANAGER", name: "Hassan", email: "hassan@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("booksSettings", { companyId: C, booksStartDate: D("2026-01-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  fake.seed("building", { id: DAYAX, companyId: C, name: "Dayax", isDeleted: false, isActive: true });
  fake.seed("building", { id: WABERI, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });
  for (const [id, name] of [[ZAHRA, "Zahra Invented"], [MARYAN, "Maryan Invented"]] as const) {
    fake.seed("user", { id, companyId: C, role: "PROPERTY_OWNER", name, email: `${name.split(" ")[0].toLowerCase()}@example.test`, phone: null, password: "x", isActive: true, isDeleted: false });
  }

  const unit = (id: string, buildingId: string, unitNumber: string, ownerId: string, from: string) => {
    fake.seed("unit", { id, companyId: C, buildingId, unitNumber, floorNumber: 1, unitType: "Other", isDeleted: false });
    fake.seed("rentalProfile", { companyId: C, unitId: id, status: "AVAILABLE" });
    fake.seed("ownership", { companyId: C, unitId: id, ownerId, startDate: D(from), endDate: null, isActive: true, isDeleted: false });
  };
  for (let n = 1; n <= 10; n++) unit(flat(n), DAYAX, String(n), ZAHRA, "2026-08-10");
  unit(W1, WABERI, "W1", MARYAN, "2026-01-01");

  // The tick: Dayax is in Property Management from 10 August, with flats 7 to 10.
  fake.seed("pmBuildingAttachment", { id: ATTACHMENT, companyId: C, buildingId: DAYAX, effectiveFrom: ATTACHED_FROM, effectiveTo: null, openSlot: "OPEN" });
  for (let n = 7; n <= 10; n++) fake.seed("rentalUnit", { companyId: C, unitId: flat(n), effectiveFrom: ATTACHED_FROM, effectiveTo: null });

  for (const [p, t, name] of [[P_AYAAN, T_AYAAN, "Ayaan Invented"], [P_SITTING, T_SITTING, "Sahra Invented"], [P_THIRD, T_THIRD, "Cabdi Invented"]] as const) {
    fake.seed("person", { id: p, companyId: C, name, origin: "BACKFILL_TENANT", isDeleted: false });
    fake.seed("tenant", { id: t, companyId: C, personId: p, displayName: name, isActive: true, isDeleted: false });
  }
  // Sahra's ACTIVE lease on flat 7 (in Property Management), and a lease in Waberi (the control).
  seedLease(L_FLAT7, flat(7), T_SITTING, "2026-09-01", "2027-08-31");
  seedLease(L_W1, W1, T_THIRD, "2026-01-01", "2026-12-31");
  return fake;
}

/** A rent schedule on the Lease: it went ACTIVE at some time and rent ran on it. */
const ranOnce = (leaseId = L_FLAT7) =>
  h.db.seed("rentSchedule", { companyId: C, leaseId, periodStartDate: D("2026-09-01"), periodEndDate: D("2026-09-30"), dueDate: D("2026-09-01"), expectedAmount: 400, paidAmount: 400, status: "PAID", isDeleted: false });

/** The building as it was before any tick: no period row and no role row anywhere. */
function neverTicked() {
  h.db.state.collections.set("pmBuildingAttachment", []);
  h.db.state.collections.set("rentalUnit", []);
}

/** A client that records every call it is asked for, as "model.method". */
function recording() {
  const calls: string[] = [];
  const real = h.db.direct as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>;
  const db = new Proxy({}, {
    get: (_t, model) => new Proxy({}, {
      get: (_d, method) => (...args: unknown[]) => {
        calls.push(`${String(model)}.${String(method)}`);
        return real[String(model)][String(method)](...args);
      },
    }),
  });
  return { db, calls };
}

type EditInput = Parameters<typeof assertLeaseUpdateAllowed>[1];

/** The Lease as it is stored, in the shape the handler hands the service. */
function stored(id = L_FLAT7): EditInput["lease"] {
  const l = leaseRow(id);
  return {
    id: l.id as string,
    unitId: l.unitId as string,
    startDate: l.startDate as Date,
    endDate: (l.endDate ?? null) as Date | null,
    moveOutDate: (l.moveOutDate ?? null) as Date | null,
    status: l.status as string,
    occupantType: l.occupantType as string,
  };
}

/** The service's own check of an edit, as `updateLease` calls it before its transaction. */
const edit = (body: EditInput["body"], id = L_FLAT7) => assertLeaseUpdateAllowed(h.db.asGlobalClient as never, { companyId: C, lease: stored(id), body, now: NOW });

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; status?: number; statusCode?: number; name: string; message: string; details?: unknown };
    return { code: err.code ?? err.name, status: err.status ?? err.statusCode, message: err.message, details: err.details };
  }
  return { code: "OK", status: 200, message: "", details: undefined };
};
const REFUSED = { code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 };
const ALLOWED = { code: "OK" };

type Body = { success: boolean; data?: Record<string, unknown>; error?: unknown; code?: string; message?: string };

/** One request through a handler. `manager: true` is Hassan, scoped as `requireManagerScope` scopes him. */
function call(handler: unknown, opts: { params?: Record<string, string>; body?: Record<string, unknown>; manager?: boolean } = {}) {
  let status = 200;
  let body = {} as Body;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: Body) {
      body = b;
      return res;
    },
  };
  const req = {
    params: opts.params ?? {},
    query: {},
    body: opts.body ?? {},
    baseUrl: "",
    originalUrl: "",
    ip: "127.0.0.1",
    user: opts.manager
      ? { id: HASSAN, email: "hassan@example.test", companyId: C, role: "MANAGER", name: "Hassan", buildingIds: [DAYAX, WABERI] }
      : { id: ADMIN, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" },
    ...(opts.manager ? { managerScope: { companyId: C, buildingIds: [DAYAX, WABERI] } } : {}),
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve((handler as (req: Request, res: Response) => unknown)(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
}

// Only the clock is pinned (13 November 2026, 12:00 in Mogadishu); timers stay real, the fake needs them.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  world();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("brief 18: the days an edit adds to a Lease (pure)", () => {
  const span = (from: string, last: string | null) => ({ from: D(from), last: last ? D(last) : null });
  const added = (before: ReturnType<typeof span>, after: ReturnType<typeof span>) => leaseDaysAdded(before, after).map((s) => [iso(s.from), iso(s.through)]);

  it("the same days, a later start, an earlier end, or both: nothing is added", () => {
    const before = span("2026-09-01", "2027-08-31");
    expect(added(before, span("2026-09-01", "2027-08-31"))).toEqual([]);
    expect(added(before, span("2026-10-01", "2027-08-31"))).toEqual([]);
    expect(added(before, span("2026-09-01", "2026-12-31"))).toEqual([]);
    expect(added(before, span("2026-10-01", "2026-12-31"))).toEqual([]);
    // An open-ended Lease given an end date is shortened; one left open-ended is unchanged.
    expect(added(span("2026-09-01", null), span("2026-09-01", "2030-01-01"))).toEqual([]);
    expect(added(span("2026-09-01", null), span("2026-09-01", null))).toEqual([]);
  });

  it("a later last day adds the days after the old last day; a cleared one adds them for ever", () => {
    const before = span("2026-09-01", "2026-12-31");
    expect(added(before, span("2026-09-01", "2027-03-31"))).toEqual([["2027-01-01", "2027-03-31"]]);
    expect(added(before, span("2026-09-01", "2027-01-01"))).toEqual([["2027-01-01", "2027-01-01"]]);
    expect(added(before, span("2026-09-01", null))).toEqual([["2027-01-01", null]]);
  });

  it("an earlier start adds the days up to the day before the old start; both ends moved out add both stretches", () => {
    const before = span("2026-09-01", "2026-12-31");
    expect(added(before, span("2026-08-01", "2026-12-31"))).toEqual([["2026-08-01", "2026-08-31"]]);
    expect(added(before, span("2026-08-01", "2027-03-31"))).toEqual([["2026-08-01", "2026-08-31"], ["2027-01-01", "2027-03-31"]]);
    // Shortened at one end and lengthened at the other: only the lengthened end is added.
    expect(added(before, span("2026-10-01", "2027-03-31"))).toEqual([["2027-01-01", "2027-03-31"]]);
  });

  it("a Lease moved wholly off its old days adds all of its new days", () => {
    const before = span("2026-09-01", "2026-12-31");
    expect(added(before, span("2027-02-01", "2027-06-30"))).toEqual([["2027-02-01", "2027-06-30"]]);
    expect(added(before, span("2026-05-01", "2026-07-31"))).toEqual([["2026-05-01", "2026-07-31"]]);
  });
});

describe("brief 18: an edit may not add days outside the Unit's role (the service, as updateLease calls it)", () => {
  /** Flat 7 leaves Property Management on 1 January 2027 (a removal dated in the future); its lease ends 31 December. */
  const leavingInJanuary = () => {
    Object.assign(role(7), { effectiveTo: D("2027-01-01") });
    Object.assign(leaseRow(), { endDate: D("2026-12-31") });
  };

  it("extending the end date past the last role day is refused by name, with the code; to the role's own end day too", async () => {
    leavingInJanuary();
    const out = await refusal(edit({ endDate: D("2027-03-31") }));
    expect(out).toMatchObject(REFUSED);
    expect(out.message).toBe(EDIT_REFUSED("7"));
    expect(out.details).toMatchObject({ units: [{ unitId: flat(7), unitNumber: "7" }] });
    // The role's `effectiveTo` day is the first day it is not in force (half-open).
    expect(await refusal(edit({ endDate: D("2027-01-01") }))).toMatchObject(REFUSED);
  });

  it("clearing the end date when the role has an end is refused", async () => {
    leavingInJanuary();
    const out = await refusal(edit({ endDate: null }));
    expect(out).toMatchObject(REFUSED);
    expect(out.message).toBe(EDIT_REFUSED("7"));
  });

  it("a move-out date after the end date and past the last role day is refused; one before the end date adds no day rent runs on", async () => {
    leavingInJanuary();
    expect(await refusal(edit({ moveOutDate: D("2027-02-15") }))).toMatchObject(REFUSED);
    // Rent runs to the end date (31 December) whatever the move-out date says: setting, moving or removing an earlier one adds nothing.
    expect(await refusal(edit({ moveOutDate: D("2026-12-15") }))).toMatchObject(ALLOWED);
    Object.assign(leaseRow(), { moveOutDate: D("2026-12-15") });
    expect(await refusal(edit({ moveOutDate: null }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ moveOutDate: D("2026-11-30") }))).toMatchObject(ALLOWED);
  });

  it("ledger review F1: rent runs on the END date, so a move-out date does not keep a lease inside the role", async () => {
    leavingInJanuary();
    // One PUT: a move-out date of 31 December and the end date cleared. No rent path reads the move-out date; rent would run for ever.
    const cleared = await refusal(edit({ moveOutDate: D("2026-12-31"), endDate: null }));
    expect(cleared).toMatchObject(REFUSED);
    expect(cleared.message).toBe(EDIT_REFUSED("7"));
    // The same with the end date moved a year on.
    expect(await refusal(edit({ moveOutDate: D("2026-12-31"), endDate: D("2027-12-31") }))).toMatchObject(REFUSED);
    // The tenant gave notice (move-out 15 December, recorded), then stays: the end date is extended, or cleared, under the earlier move-out date.
    Object.assign(leaseRow(), { moveOutDate: D("2026-12-15") });
    expect(await refusal(edit({ endDate: D("2027-03-31") }))).toMatchObject(REFUSED);
    expect(await refusal(edit({ endDate: null }))).toMatchObject(REFUSED);
    // A lease with an end date of 31 August 2027 and a move-out date of 15 December is billed to August: it is
    // already OUTSIDE the role. It keeps the days it has, is shortened freely, and is refused one more day.
    Object.assign(leaseRow(), { endDate: D("2027-08-31") });
    expect(await refusal(edit({ moveOutDate: null }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ endDate: D("2026-12-31") }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ endDate: D("2027-09-01") }))).toMatchObject(REFUSED);
  });

  it("ledger review F1: N1's own flat, one PUT with a move-out date and no end date, is refused", async () => {
    Object.assign(role(10), { effectiveTo: D("2027-01-01") });
    const made = await runCreateLeaseTransaction({ companyId: C, unitId: flat(10), data: { startDate: D("2026-12-01"), endDate: D("2026-12-31"), rentAmount: 550, tenants: [{ tenantId: T_AYAAN, role: "PRIMARY" }] } as never });
    const out = await refusal(edit({ moveOutDate: D("2026-12-31"), endDate: null }, made.id));
    expect(out).toMatchObject(REFUSED);
    expect(out.message).toBe(EDIT_REFUSED("10"));
    expect(await refusal(edit({ moveOutDate: D("2026-12-31"), endDate: D("2027-12-31") }, made.id))).toMatchObject(REFUSED);
  });

  it("ledger review F1: a lease with a move-out date and no end date is not moved onto a flat whose role ends at the move-out date", async () => {
    // Sahra's lease is open-ended with a move-out date of 31 December: rent runs until someone ends it.
    Object.assign(leaseRow(), { endDate: null, moveOutDate: D("2026-12-31") });
    Object.assign(role(8), { effectiveTo: D("2027-01-01") });
    const out = await refusal(changeLeaseUnit({ companyId: C, leaseId: L_FLAT7, newUnitId: flat(8) }));
    expect(out).toMatchObject(REFUSED);
    expect(out.message).toContain("Unit 8 is not in Property Management");
    expect(leaseRow()).toMatchObject({ unitId: flat(7) });
    // Onto a flat whose role is open it moves.
    expect(await changeLeaseUnit({ companyId: C, leaseId: L_FLAT7, newUnitId: flat(9) })).toMatchObject({ unitId: flat(9) });
  });

  it("moving the start before the first role day is refused; to the first role day is allowed", async () => {
    // Flat 7's role began on 10 August; the lease on 1 September.
    const out = await refusal(edit({ startDate: D("2026-08-01") }));
    expect(out).toMatchObject(REFUSED);
    expect(out.message).toBe(EDIT_REFUSED("7"));
    expect(await refusal(edit({ startDate: D("2026-08-10") }))).toMatchObject(ALLOWED);
  });

  it("shortening is allowed, and so is an extension that stays inside the role", async () => {
    leavingInJanuary();
    expect(await refusal(edit({ endDate: D("2026-11-30") }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ startDate: D("2026-10-01") }))).toMatchObject(ALLOWED);
    Object.assign(leaseRow(), { endDate: D("2026-11-30") });
    expect(await refusal(edit({ endDate: D("2026-12-31") }))).toMatchObject(ALLOWED);
  });

  it("on an open role a lease is extended and open-ended as before", async () => {
    expect(await refusal(edit({ endDate: D("2029-08-31") }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ endDate: null }))).toMatchObject(ALLOWED);
  });

  it("an extension onto a second role that follows the first without a gap is allowed: only the added days are judged", async () => {
    leavingInJanuary();
    // Flat 7 is put back from 1 January 2027: no single role row covers September to March, but the added days are covered.
    h.db.seed("rentalUnit", { companyId: C, unitId: flat(7), effectiveFrom: D("2027-01-01"), effectiveTo: null });
    expect(await refusal(edit({ endDate: D("2027-03-31") }))).toMatchObject(ALLOWED);
    // Put back only from 1 February: January is not covered, so the same extension is refused.
    Object.assign(h.db.all("rentalUnit").find((r) => r.unitId === flat(7) && iso(r.effectiveFrom) === "2027-01-01")!, { effectiveFrom: D("2027-02-01") });
    expect(await refusal(edit({ endDate: D("2027-03-31") }))).toMatchObject(REFUSED);
  });

  it("a removal dated in the future, then the edit (ledger re-check N1): the lease made inside the window cannot be extended or open-ended past it", async () => {
    // Flat 10 is taken out from 1 January 2027 while vacant; a December lease is accepted (Brief 17, F3).
    Object.assign(role(10), { effectiveTo: D("2027-01-01") });
    const made = await runCreateLeaseTransaction({ companyId: C, unitId: flat(10), data: { startDate: D("2026-12-01"), endDate: D("2026-12-31"), rentAmount: 550, tenants: [{ tenantId: T_AYAAN, role: "PRIMARY" }] } as never });
    expect(made).toMatchObject({ unitId: flat(10), status: "PENDING" });
    const extended = await refusal(edit({ endDate: D("2027-03-31") }, made.id));
    expect(extended).toMatchObject(REFUSED);
    expect(extended.message).toBe(EDIT_REFUSED("10"));
    expect(await refusal(edit({ endDate: null }, made.id))).toMatchObject(REFUSED);
    // Going ACTIVE with the dates it has, and ending a day early, are not refused.
    expect(await refusal(edit({ status: "ACTIVE" }, made.id))).toMatchObject(ALLOWED);
    // Ending a day early is never refused by THIS rule. (A 30-day lease is under the company's minimum term, which is an older rule with its own refusal.)
    const shortened = await refusal(edit({ endDate: D("2026-12-30") }, made.id));
    expect(shortened).not.toMatchObject(REFUSED);
    expect(shortened.code).toBe("LeaseMinimumError");
  });

  it("in a building ticked for the future, a start moved before the role's first day is refused", async () => {
    Object.assign(h.db.all("pmBuildingAttachment")[0], { effectiveFrom: D("2026-12-01") });
    for (let n = 7; n <= 10; n++) Object.assign(role(n), { effectiveFrom: D("2026-12-01") });
    Object.assign(leaseRow(), { startDate: D("2026-12-01"), status: "PENDING" });
    expect(await refusal(edit({ startDate: D("2026-11-20") }))).toMatchObject(REFUSED);
    expect(await refusal(edit({ startDate: D("2026-12-15") }))).toMatchObject(ALLOWED);
  });
});

describe("brief 18: a Lease that already lies outside the role stays editable, and endable", () => {
  /** Flat 7's role was ended on 1 November; Sahra's lease runs on to 31 August 2027, outside it. */
  const roleRemoved = () => Object.assign(role(7), { effectiveTo: D("2026-11-01") });

  it("an edit that names no date is allowed, and reads nothing of Property Management", async () => {
    roleRemoved();
    expect(await refusal(edit({}))).toMatchObject(ALLOWED);
    const rec = recording();
    await assertLeaseUpdateAllowed(rec.db as never, { companyId: C, lease: stored(), body: {}, now: NOW });
    expect(rec.calls).toEqual([]);
  });

  it("a form that sends back the dates the lease already has (with a new rent or note) is allowed", async () => {
    roleRemoved();
    expect(await refusal(edit({ startDate: D("2026-09-01"), endDate: D("2027-08-31") }))).toMatchObject(ALLOWED);
    // The same calendar days at another time of day are the same days.
    expect(await refusal(edit({ startDate: new Date("2026-09-01T09:00:00Z"), endDate: new Date("2027-08-31T21:00:00Z") }))).toMatchObject(ALLOWED);
  });

  it("shortening it at either end is allowed", async () => {
    roleRemoved();
    expect(await refusal(edit({ endDate: D("2026-12-31") }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ startDate: D("2026-10-15") }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ moveOutDate: D("2026-11-30") }))).toMatchObject(ALLOWED);
  });

  it("ending it is allowed whatever its dates: terminated, cancelled or expired", async () => {
    roleRemoved();
    expect(await refusal(edit({ status: "TERMINATED" }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ status: "TERMINATED", moveOutDate: D("2027-09-15"), endDate: D("2027-09-15") }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ status: "CANCELLED" }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ status: "EXPIRED" }))).toMatchObject(ALLOWED);
  });

  it("a pending lease already outside the role may still go ACTIVE on the dates it has", async () => {
    roleRemoved();
    Object.assign(leaseRow(), { status: "PENDING" });
    expect(await refusal(edit({ status: "ACTIVE" }))).toMatchObject(ALLOWED);
  });

  it("but one more day at either end is refused", async () => {
    roleRemoved();
    expect(await refusal(edit({ endDate: D("2027-09-01") }))).toMatchObject(REFUSED);
    expect(await refusal(edit({ endDate: null }))).toMatchObject(REFUSED);
    expect(await refusal(edit({ startDate: D("2026-08-01") }))).toMatchObject(REFUSED);
    // A lease let before the rule on a flat that never held a role (flat 2): the same.
    seedLease(L_FLAT2, flat(2), T_AYAAN, "2026-06-01", "2027-05-31");
    expect(await refusal(edit({ endDate: D("2027-06-01") }, L_FLAT2))).toMatchObject(REFUSED);
    expect(await refusal(edit({ endDate: D("2027-04-30") }, L_FLAT2))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ status: "TERMINATED" }, L_FLAT2))).toMatchObject(ALLOWED);
  });
});

describe("brief 18: an ended Lease brought back holds its days anew", () => {
  it("is refused when its flat has no role for the days it would run from today, and allowed when it has", async () => {
    // Sahra's lease ran (it has a rent schedule) and was terminated; flat 7 was then taken out from 1 December
    // (nothing stopped it: the flat was not let).
    ranOnce();
    Object.assign(leaseRow(), { status: "TERMINATED" });
    Object.assign(role(7), { effectiveTo: D("2026-12-01") });
    const back = await refusal(edit({ status: "ACTIVE" }));
    expect(back).toMatchObject(REFUSED);
    expect(back.message).toBe(EDIT_REFUSED("7"));
    expect(await refusal(edit({ status: "PENDING" }))).toMatchObject(REFUSED);
    // Brought back to end before the flat leaves: allowed.
    expect(await refusal(edit({ status: "ACTIVE", endDate: D("2026-11-30") }))).toMatchObject(ALLOWED);
    // The days already lived are not asked about: a role that began after the lease did, but before today, covers it.
    Object.assign(role(7), { effectiveFrom: D("2026-10-01"), effectiveTo: null });
    expect(await refusal(edit({ status: "ACTIVE" }))).toMatchObject(ALLOWED);
    // Left ended, it is never judged.
    Object.assign(role(7), { effectiveTo: D("2026-11-01") });
    expect(await refusal(edit({ endDate: D("2028-01-01") }))).toMatchObject(ALLOWED);
  });

  it("ledger review F2: a lease that never ran is given schedules for its whole term when it goes ACTIVE, so it is judged from its first day", async () => {
    // Flat 7's role began on 1 October, after the lease's first day (1 September) and before today.
    Object.assign(role(7), { effectiveFrom: D("2026-10-01") });
    // Cancelled while pending: no rent schedule. From today the role covers it; from 1 September it does not.
    Object.assign(leaseRow(), { status: "CANCELLED" });
    const back = await refusal(edit({ status: "ACTIVE" }));
    expect(back).toMatchObject(REFUSED);
    expect(back.message).toBe(EDIT_REFUSED("7"));
    expect(await refusal(edit({ status: "PENDING" }))).toMatchObject(REFUSED);
    // Brought back to begin on the role's first day: allowed.
    expect(await refusal(edit({ status: "ACTIVE", startDate: D("2026-10-01") }))).toMatchObject(ALLOWED);
    // A terminated or expired lease with no rent schedule never ran either.
    Object.assign(leaseRow(), { status: "TERMINATED" });
    expect(await refusal(edit({ status: "ACTIVE" }))).toMatchObject(REFUSED);
    Object.assign(leaseRow(), { status: "EXPIRED" });
    expect(await refusal(edit({ status: "ACTIVE" }))).toMatchObject(REFUSED);
    // Once it has a schedule it ran: judged from today, and the role covers it. A CANCELLED one is still judged from its first day.
    ranOnce();
    expect(await refusal(edit({ status: "ACTIVE" }))).toMatchObject(ALLOWED);
    Object.assign(leaseRow(), { status: "CANCELLED" });
    expect(await refusal(edit({ status: "ACTIVE" }))).toMatchObject(REFUSED);
  });
});

describe("brief 18, THE CONTROL: a building with no Property Management period edits exactly as before", () => {
  it("Waberi: extended, open-ended and back-dated; Dayax too once it was never ticked", async () => {
    expect(await refusal(edit({ endDate: D("2028-12-31") }, L_W1))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ endDate: null }, L_W1))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ startDate: D("2025-06-01") }, L_W1))).toMatchObject(ALLOWED);
    neverTicked();
    expect(await refusal(edit({ endDate: null }))).toMatchObject(ALLOWED);
    expect(await refusal(edit({ startDate: D("2026-01-01"), endDate: D("2029-12-31") }))).toMatchObject(ALLOWED);
    seedLease(L_FLAT2, flat(2), T_AYAAN, "2026-06-01", "2027-05-31");
    expect(await refusal(edit({ endDate: null }, L_FLAT2))).toMatchObject(ALLOWED);
  });
});

describe("brief 18: a swap lands each Lease on the other's Unit, judged as a Lease moved onto a Unit", () => {
  it("a swap that would land a lease on a flat with no role is refused, and neither lease moves", async () => {
    // A lease let before the rule on flat 2 (no role).
    seedLease(L_FLAT2, flat(2), T_AYAAN, "2026-06-01", "2027-05-31");
    const out = await refusal(swapLeaseUnits({ companyId: C, leaseIdA: L_FLAT7, leaseIdB: L_FLAT2 }));
    expect(out).toMatchObject(REFUSED);
    expect(out.message).toBe("Unit 2 is not in Property Management for the days of this lease, so the lease cannot begin on it. Add the unit to Property Management on its building's page for those days first. Nothing was changed.");
    expect(leaseRow(L_FLAT7)).toMatchObject({ unitId: flat(7) });
    expect(leaseRow(L_FLAT2)).toMatchObject({ unitId: flat(2) });
  });

  it("a swap onto a flat whose role ends before the lease does is refused; between two flats in Property Management it is made", async () => {
    seedLease(L_FLAT8, flat(8), T_AYAAN, "2026-10-01", "2026-12-31");
    // Flat 8 leaves on 1 January 2027: its own lease ends in time, but Sahra's (to 31 August 2027) would run past it there.
    Object.assign(role(8), { effectiveTo: D("2027-01-01") });
    const out = await refusal(swapLeaseUnits({ companyId: C, leaseIdA: L_FLAT7, leaseIdB: L_FLAT8 }));
    expect(out).toMatchObject(REFUSED);
    expect(out.message).toContain("Unit 8 is not in Property Management");
    expect(leaseRow(L_FLAT7)).toMatchObject({ unitId: flat(7) });
    Object.assign(role(8), { effectiveTo: null });
    const swapped = await swapLeaseUnits({ companyId: C, leaseIdA: L_FLAT7, leaseIdB: L_FLAT8 });
    expect(swapped.leaseA).toMatchObject({ unitId: flat(8) });
    expect(swapped.leaseB).toMatchObject({ unitId: flat(7) });
  });

  it("THE CONTROL: with no period the same swap is made as before", async () => {
    neverTicked();
    seedLease(L_FLAT2, flat(2), T_AYAAN, "2026-06-01", "2027-05-31");
    const swapped = await swapLeaseUnits({ companyId: C, leaseIdA: L_FLAT7, leaseIdB: L_FLAT2 });
    expect(swapped.leaseA).toMatchObject({ unitId: flat(2) });
    expect(swapped.leaseB).toMatchObject({ unitId: flat(7) });
  });
});

describe("brief 18: through the handlers (the administrator's and the manager's routes share them)", () => {
  const put = (body: Record<string, unknown>, manager = false, leaseId = L_FLAT7) => call(updateLease, { params: { leaseId }, body, manager });

  it("PUT /leases/:id answers 409 with the code and the sentence, and nothing is written; the manager gets the same", async () => {
    Object.assign(role(7), { effectiveTo: D("2027-01-01") });
    Object.assign(leaseRow(), { endDate: D("2026-12-31") });
    for (const manager of [false, true]) {
      const out = await put({ endDate: "2027-03-31", notes: "Extended by phone" }, manager);
      expect(out.status).toBe(409);
      expect(out.body).toEqual({ success: false, error: EDIT_REFUSED("7"), code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
    }
    const cleared = await put({ endDate: null });
    expect(cleared.status).toBe(409);
    expect(cleared.body.code).toBe(UNIT_NOT_IN_PROPERTY_MANAGEMENT);
    expect(iso(leaseRow().endDate)).toBe("2026-12-31");
    expect(leaseRow().notes ?? null).toBeNull();
  });

  it("ledger review F7: the re-check INSIDE the transaction refuses an extension whose flat left Property Management after the first check", async () => {
    // Flat 7's role is open when the edit is checked before the transaction; it is ended (from 1 January) before the transaction begins.
    Object.assign(leaseRow(), { endDate: D("2026-12-31") });
    h.betweenCheckAndTransaction = () => Object.assign(role(7), { effectiveTo: D("2027-01-01") });
    const out = await put({ endDate: "2027-03-31", notes: "Extended by phone" });
    expect(h.betweenCheckAndTransaction).toBeNull(); // the hook ran: the first check had passed
    expect(out.status).toBe(409);
    expect(out.body).toEqual({ success: false, error: EDIT_REFUSED("7"), code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
    expect(iso(leaseRow().endDate)).toBe("2026-12-31");
    expect(leaseRow().notes ?? null).toBeNull();
  });

  it("ledger review F1 through the handler: one PUT with a move-out date and the end date cleared answers 409", async () => {
    Object.assign(role(7), { effectiveTo: D("2027-01-01") });
    Object.assign(leaseRow(), { endDate: D("2026-12-31") });
    const out = await put({ moveOutDate: "2026-12-31", endDate: null });
    expect(out.status).toBe(409);
    expect(out.body).toEqual({ success: false, error: EDIT_REFUSED("7"), code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
    expect(iso(leaseRow().endDate)).toBe("2026-12-31");
    expect(leaseRow().moveOutDate ?? null).toBeNull();
  });

  it("a note on a lease already outside the role is saved, with the dates the form sends back", async () => {
    Object.assign(role(7), { effectiveTo: D("2026-11-01") });
    const out = await put({ notes: "Key handed to the caretaker", startDate: "2026-09-01", endDate: "2027-08-31" });
    expect(out.status).toBe(200);
    expect(out.body.success).toBe(true);
    expect(leaseRow()).toMatchObject({ notes: "Key handed to the caretaker", status: "ACTIVE" });
  });

  it("a lease already outside the role is shortened, and then terminated", async () => {
    Object.assign(role(7), { effectiveTo: D("2026-11-01") });
    const shortened = await put({ endDate: "2026-12-31" });
    expect(shortened.status).toBe(200);
    expect(iso(leaseRow().endDate)).toBe("2026-12-31");
    const ended = await put({ status: "TERMINATED", terminationReason: "The tenant left" });
    expect(ended.status).toBe(200);
    expect(leaseRow()).toMatchObject({ status: "TERMINATED" });
  });

  it("POST /leases/swap-units answers 409 with the code", async () => {
    seedLease(L_FLAT2, flat(2), T_AYAAN, "2026-06-01", "2027-05-31");
    const out = await call(swapLeaseUnitsHandler, { body: { leaseIdA: L_FLAT7, leaseIdB: L_FLAT2 } });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
    expect(leaseRow(L_FLAT7)).toMatchObject({ unitId: flat(7) });
  });
});
