import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 17 (the owner's ruling of 13 November 2026), the predicate and the MONEY:
 *
 *   "The per-unit Property Management role decides, only in buildings that have a Property
 *    Management period, for the manager's lists, the charge run and the lease form. ... Billing an
 *    owner-service charge by OWNERSHIP alone is wrong in principle: Hodan and Cali own their flats
 *    and never asked Sukaan to manage anything. A charge is owed because a service was agreed, never
 *    because someone owns something."
 *
 * Dayax: ten flats, a Property Management period from 10 August 2026, four roles (flats 7 to 10).
 * Hodan owns flats 1 to 3 and Cali 4 to 6: no role. Zahra owns 7 and 8, Faarax 9 and 10.
 * Waberi Heights is the CONTROL: no period and no role row at all, as every building was before.
 *
 * Written to FAIL on the parent (phase-0/boundaries @ 65a58c3: the run bills Hodan and Cali, a lease
 * and a reservation are taken on flat 1) and PASS after. FakePrisma with the schema, the real
 * services; only the global client is the fake, and the books posting of an issued owner invoice is
 * recorded instead of posted (who is billed is what is under test, not the chart). The handlers'
 * lists are in src/controller/manager/manager-pm-scope.b17.test.ts. Every name and number is invented.
 *
 * NOTE: the fake returns the whole row whatever `select` says, so rows are compared with
 * `toMatchObject`; ids are 24 hex characters because some lookups refuse anything else.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  posted: [] as Array<{ ownerId: string; unitIds: string[]; amounts: number[] }>,
  /** Runs once, between a Lease's checks before its transaction and the transaction itself. */
  betweenCheckAndTransaction: null as null | (() => void),
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/services/books/owner-postings.service", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  postOwnerInvoiceIssued: async (_tx: unknown, input: { invoice: { ownerId: string }; lines: Array<{ amount: number; unitId?: string | null }> }) => {
    h.posted.push({ ownerId: input.invoice.ownerId, unitIds: input.lines.map((l) => l.unitId as string), amounts: input.lines.map((l) => l.amount) });
  },
}));

// The Unit's letting guard is ensured after the Lease's outside checks and before its transaction: the
// one place a test can change the world between the two (ledger review F10, the inside re-check).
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
import { changeLeaseUnit, runCreateLeaseTransaction } from "@/services/lease.service";
import { createOwnerInvoice, draftOwnerInvoice, generateOwnerInvoices, OwnerInvoiceError, previewOwnerInvoiceGeneration } from "@/services/owner-invoice/owner-invoice.service";
import { createReservation, forfeitReservation, refundReservation, type PmDb } from "./reservation/reservation.service";
import { assertUnitsInPm, pmScopeToday, unitIdsOutsidePm, UnitNotInPropertyManagementError, UNIT_NOT_IN_PROPERTY_MANAGEMENT } from "./pm-unit-scope";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const OTHER_COMPANY = hex(0xc9);
const DAYAX = hex(0xb1);
const WABERI = hex(0xb2);
const ATTACHMENT = hex(0xa77);
const flat = (n: number) => hex(0x100 + n); // Dayax flats 1 to 10
const W1 = hex(0x201);
const W2 = hex(0x202);
const W3 = hex(0x203);
const HODAN = hex(0x0a1);
const CALI = hex(0x0a2);
const ZAHRA = hex(0x0a3);
const FAARAX = hex(0x0a4);
const MARYAN = hex(0x0a5);
const BANK = hex(0xe01);
const P_AYAAN = hex(0xd01);
const T_AYAAN = hex(0x7e1);
const P_SITTING = hex(0xd02);
const T_SITTING = hex(0x7e2);
const L_FLAT7 = hex(0xf07);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const TODAY = D("2026-11-13");
const NOW = new Date("2026-11-13T09:00:00Z");
const ATTACHED_FROM = D("2026-08-10");
const RATE = 25;

const sorted = (ids: string[]) => [...ids].sort();
const flats = (...ns: number[]) => ns.map(flat);
const role = (n: number) => h.db.all("rentalUnit").find((r) => r.unitId === flat(n))!;
const attachment = () => h.db.all("pmBuildingAttachment").find((a) => a.id === ATTACHMENT)!;

function world() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  h.posted = [];
  h.betweenCheckAndTransaction = null;
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  fake.seed("booksSettings", { companyId: C, booksStartDate: D("2026-01-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  fake.seed("account", { id: BANK, companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  fake.seed("building", { id: DAYAX, companyId: C, name: "Dayax", isDeleted: false });
  fake.seed("building", { id: WABERI, companyId: C, name: "Waberi Heights", isDeleted: false });

  const owner = (id: string, name: string) =>
    fake.seed("user", { id, companyId: C, role: "PROPERTY_OWNER", name, email: `${name.split(" ")[0].toLowerCase()}@example.test`, phone: null, password: "x", isActive: true, isDeleted: false });
  owner(HODAN, "Hodan Invented");
  owner(CALI, "Cali Invented");
  owner(ZAHRA, "Zahra Invented");
  owner(FAARAX, "Faarax Invented");
  owner(MARYAN, "Maryan Invented");

  const unit = (id: string, buildingId: string, unitNumber: string, ownerId: string | null, from: string) => {
    fake.seed("unit", { id, companyId: C, buildingId, unitNumber, floorNumber: 1, unitType: "Other", isDeleted: false });
    // Every flat carries a rate: nobody is left out of the run for want of one.
    fake.seed("rentalProfile", { companyId: C, unitId: id, status: "AVAILABLE", serviceChargeOverride: RATE });
    if (ownerId) fake.seed("ownership", { companyId: C, unitId: id, ownerId, startDate: D(from), endDate: null, isActive: true, isDeleted: false });
  };
  const ownerOfFlat = (n: number) => (n <= 3 ? HODAN : n <= 6 ? CALI : n <= 8 ? ZAHRA : FAARAX);
  for (let n = 1; n <= 10; n++) unit(flat(n), DAYAX, String(n), ownerOfFlat(n), "2026-08-10");
  unit(W1, WABERI, "W1", MARYAN, "2026-01-01");
  unit(W2, WABERI, "W2", MARYAN, "2026-01-01");
  unit(W3, WABERI, "W3", null, "2026-01-01");

  // The tick: Dayax is in Property Management from 10 August, with flats 7 to 10.
  fake.seed("pmBuildingAttachment", { id: ATTACHMENT, companyId: C, buildingId: DAYAX, effectiveFrom: ATTACHED_FROM, effectiveTo: null, openSlot: "OPEN" });
  for (let n = 7; n <= 10; n++) fake.seed("rentalUnit", { companyId: C, unitId: flat(n), effectiveFrom: ATTACHED_FROM, effectiveTo: null });

  // A prospective tenant, and a sitting tenant with an ACTIVE lease on flat 7.
  fake.seed("person", { id: P_AYAAN, companyId: C, name: "Ayaan Invented", origin: "BACKFILL_TENANT", isDeleted: false });
  fake.seed("tenant", { id: T_AYAAN, companyId: C, personId: P_AYAAN, displayName: "Ayaan Invented", isActive: true, isDeleted: false });
  fake.seed("person", { id: P_SITTING, companyId: C, name: "Sahra Invented", origin: "BACKFILL_TENANT", isDeleted: false });
  fake.seed("tenant", { id: T_SITTING, companyId: C, personId: P_SITTING, displayName: "Sahra Invented", isActive: true, isDeleted: false });
  fake.seed("lease", { id: L_FLAT7, companyId: C, unitId: flat(7), startDate: D("2026-09-01"), endDate: D("2027-08-31"), rentAmount: 400, status: "ACTIVE", occupantType: "TENANT", isDeleted: false, isArchived: false, isHistorical: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
  fake.seed("leaseTenant", { companyId: C, leaseId: L_FLAT7, tenantId: T_SITTING, role: "PRIMARY", isActive: true, isDeleted: false });
  return fake;
}

/** The building as it was before any tick: no period row and no role row anywhere. */
function neverTicked() {
  h.db.state.collections.set("pmBuildingAttachment", []);
  h.db.state.collections.set("rentalUnit", []);
}

/** A client that records every read it is asked for, as "model.method". */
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

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; status?: number; statusCode?: number; name: string; message: string; details?: unknown };
    return { code: err.code ?? err.name, status: err.status ?? err.statusCode, message: err.message, details: err.details };
  }
  return { code: "OK", status: 200, message: "", details: undefined };
};

const db = () => h.db.asGlobalClient as unknown;

// Only the clock is pinned (13 November 2026, 12:00 in Mogadishu); timers stay real, the fake needs them.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  world();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("brief 17: the one predicate, which Units are outside Property Management", () => {
  it("Dayax: the six flats with no role are outside; the four with a role in force are in", async () => {
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], TODAY))).toEqual(flats(1, 2, 3, 4, 5, 6));
    // Asked for the whole Company, or for both buildings: the same six. Waberi adds nothing.
    expect(sorted(await unitIdsOutsidePm(db(), C, null, TODAY))).toEqual(flats(1, 2, 3, 4, 5, 6));
    expect(sorted(await unitIdsOutsidePm(db(), C, [WABERI, DAYAX], TODAY))).toEqual(flats(1, 2, 3, 4, 5, 6));
    // Narrowed to named Units: only those of them that are outside.
    expect(await unitIdsOutsidePm(db(), C, null, TODAY, [flat(2), flat(9), W1])).toEqual([flat(2)]);
  });

  it("THE CONTROL: a building with no period adds nothing, and nothing is read after the one empty period read", async () => {
    const waberi = recording();
    expect(await unitIdsOutsidePm(waberi.db, C, [WABERI], TODAY)).toEqual([]);
    expect(waberi.calls).toEqual(["pmBuildingAttachment.findMany"]);

    // A Company with no period at all (every Company before the tick existed; the golden-master Company).
    neverTicked();
    const company = recording();
    expect(await unitIdsOutsidePm(company.db, C, null)).toEqual([]);
    expect(company.calls).toEqual(["pmBuildingAttachment.findMany"]);
    // No building asked about: not even that read.
    const none = recording();
    expect(await unitIdsOutsidePm(none.db, C, [])).toEqual([]);
    expect(none.calls).toEqual([]);
  });

  it("a role that has ended is out from its end day on (half-open), and was in the day before", async () => {
    Object.assign(role(7), { effectiveTo: D("2026-11-01") });
    expect(await unitIdsOutsidePm(db(), C, [DAYAX], D("2026-10-31"), [flat(7)])).toEqual([]);
    expect(await unitIdsOutsidePm(db(), C, [DAYAX], D("2026-11-01"), [flat(7)])).toEqual([flat(7)]);
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], TODAY))).toEqual(flats(1, 2, 3, 4, 5, 6, 7));
  });

  it("a role dated in the future is not in force yet; one whose effectiveTo was never set (MongoDB unset) is open", async () => {
    Object.assign(role(8), { effectiveFrom: D("2026-12-01") });
    delete (role(9) as Record<string, unknown>).effectiveTo;
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], TODAY))).toEqual(flats(1, 2, 3, 4, 5, 6, 8));
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], D("2026-12-01")))).toEqual(flats(1, 2, 3, 4, 5, 6));
  });

  it("an ended period: the building stays a Property Management building and no Unit of it is in", async () => {
    // What endPmBuilding writes: every open role ended on the day, then the period closed.
    for (let n = 7; n <= 10; n++) Object.assign(role(n), { effectiveTo: D("2026-11-01") });
    Object.assign(attachment(), { effectiveTo: D("2026-11-01"), openSlot: ATTACHMENT });
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], TODAY))).toEqual(flats(1, 2, 3, 4, 5, 6, 7, 8, 9, 10));
    // Judged on a day inside the period, the four were in.
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], D("2026-10-15")))).toEqual(flats(1, 2, 3, 4, 5, 6));
  });

  it("ledger review F1: a period dated in the future already governs; before its first day no Unit of the building is in", async () => {
    Object.assign(attachment(), { effectiveFrom: D("2026-12-01") });
    for (let n = 7; n <= 10; n++) Object.assign(role(n), { effectiveFrom: D("2026-12-01") });
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], TODAY))).toEqual(flats(1, 2, 3, 4, 5, 6, 7, 8, 9, 10));
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], D("2026-11-30")))).toEqual(flats(1, 2, 3, 4, 5, 6, 7, 8, 9, 10));
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], D("2026-12-01")))).toEqual(flats(1, 2, 3, 4, 5, 6));
    // The control beside it is still untouched.
    expect(await unitIdsOutsidePm(db(), C, [WABERI], TODAY)).toEqual([]);
  });

  it("another Company's period or role never counts, and a deleted Unit is not listed", async () => {
    Object.assign(attachment(), { companyId: OTHER_COMPANY });
    expect(await unitIdsOutsidePm(db(), C, [DAYAX], TODAY)).toEqual([]);
    Object.assign(attachment(), { companyId: C });
    Object.assign(role(10), { companyId: OTHER_COMPANY });
    Object.assign(h.db.all("unit").find((u) => u.id === flat(1))!, { isDeleted: true });
    expect(sorted(await unitIdsOutsidePm(db(), C, [DAYAX], TODAY))).toEqual(flats(2, 3, 4, 5, 6, 10));
  });

  it("the clock: with no day given it is today in the Company's zone (Brief 15), as a UTC-midnight label", async () => {
    // 22:30 UTC on 31 October is 01:30 on 1 November in Mogadishu.
    expect((await pmScopeToday(db(), C, new Date("2026-10-31T22:30:00Z"))).toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect((await pmScopeToday(db(), C, new Date("2026-10-31T20:59:00Z"))).toISOString()).toBe("2026-10-31T00:00:00.000Z");
    // The zone is read only once a period is found: Waberi (no period) never reads the Company.
    const waberi = recording();
    await unitIdsOutsidePm(waberi.db, C, [WABERI]);
    expect(waberi.calls).not.toContain("company.findFirst");
    const dayax = recording();
    expect(sorted(await unitIdsOutsidePm(dayax.db, C, [DAYAX]))).toEqual(flats(1, 2, 3, 4, 5, 6));
    expect(dayax.calls).toEqual(["pmBuildingAttachment.findMany", "company.findFirst", "unit.findMany", "rentalUnit.findMany"]);
  });

  it("the refusal names the Units by number, in plain words, with the code and 409", async () => {
    const out = await refusal(assertUnitsInPm(db(), { companyId: C, unitIds: [flat(1), flat(9), flat(2)], on: TODAY, sentence: (w) => `${w.subject} ${w.verb} not in Property Management.` }));
    expect(out).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409, message: "Units 1 and 2 are not in Property Management." });
    expect(out.details).toMatchObject({ units: [{ unitId: flat(1), unitNumber: "1" }, { unitId: flat(2), unitNumber: "2" }] });
    await expect(assertUnitsInPm(db(), { companyId: C, unitIds: [flat(9), W1], on: TODAY, sentence: () => "never" })).resolves.toBeUndefined();
  });
});

describe("brief 17, MONEY: the Owner Service Charge is owed for a Unit in Property Management, never for ownership alone", () => {
  const rowsOf = async (month: string) => (await previewOwnerInvoiceGeneration({ companyId: C, month, scope: null })).rows;

  it("the preview has no row for Hodan or Cali although every flat carries a rate; the others are as they were", async () => {
    const preview = await previewOwnerInvoiceGeneration({ companyId: C, month: "2026-09", scope: null });
    expect(preview.rows.map((r) => r.owner.name)).toEqual(["Faarax Invented", "Maryan Invented", "Zahra Invented"]);
    expect(preview.rows).toMatchObject([
      { owner: { id: FAARAX }, unitCount: 2, unitsWithoutRate: 0, totalAmount: 50, status: "READY" },
      { owner: { id: MARYAN }, unitCount: 2, unitsWithoutRate: 0, totalAmount: 50, status: "READY" },
      { owner: { id: ZAHRA }, unitCount: 2, unitsWithoutRate: 0, totalAmount: 50, status: "READY" },
    ]);
    expect(preview.totals).toMatchObject({ owners: 3, ready: 3, units: 6, amount: 150 });
  });

  it("a manager of Dayax sees the same: his run has rows for Zahra and Faarax only", async () => {
    const preview = await previewOwnerInvoiceGeneration({ companyId: C, month: "2026-09", scope: [DAYAX] });
    expect(preview.rows.map((r) => r.owner.id)).toEqual([FAARAX, ZAHRA]);
  });

  it("generate creates no invoice for Hodan or Cali and posts nothing for flats 1 to 6", async () => {
    const out = await generateOwnerInvoices({ companyId: C, month: "2026-09", scope: null, createdById: null });
    expect(out.created.map((c) => c.ownerName)).toEqual(["Faarax Invented", "Maryan Invented", "Zahra Invented"]);
    expect(out.created).toMatchObject([{ totalAmount: 50 }, { totalAmount: 50 }, { totalAmount: 50 }]);
    expect(out.skipped).toEqual([]);
    expect(sorted(h.db.all("ownerInvoice").map((i) => i.ownerId as string))).toEqual(sorted([FAARAX, MARYAN, ZAHRA]));
    expect(sorted(h.db.all("ownerInvoiceLine").map((l) => l.unitId as string))).toEqual(sorted([...flats(7, 8, 9, 10), W1, W2]));
    // What reached the books: Owner Receivable against Owner Service Charge Income for those six Units only.
    expect(sorted(h.posted.flatMap((p) => p.unitIds))).toEqual(sorted([...flats(7, 8, 9, 10), W1, W2]));
    expect(h.posted.map((p) => p.ownerId)).not.toContain(HODAN);
    expect(h.posted.map((p) => p.ownerId)).not.toContain(CALI);
    expect(h.posted.flatMap((p) => p.amounts)).toEqual([RATE, RATE, RATE, RATE, RATE, RATE]);
  });

  it("ledger review F10: an owner with one flat in and three out is invoiced for the one, at its unchanged amount, and only that is posted", async () => {
    // Hodan buys flat 8 as well (it was Zahra's): flats 1 to 3 have no role, flat 8 has.
    Object.assign(h.db.all("ownership").find((o) => o.unitId === flat(8))!, { ownerId: HODAN });
    const preview = await previewOwnerInvoiceGeneration({ companyId: C, month: "2026-09", scope: null });
    expect(preview.rows.find((r) => r.owner.id === HODAN)).toMatchObject({ unitCount: 1, unitsWithoutRate: 0, totalAmount: RATE, status: "READY" });

    const out = await generateOwnerInvoices({ companyId: C, month: "2026-09", scope: null, createdById: null });
    expect(out.skipped).toEqual([]);
    expect(out.created.find((c) => c.ownerName === "Hodan Invented")).toMatchObject({ totalAmount: RATE });
    const hodans = h.db.all("ownerInvoice").filter((i) => i.ownerId === HODAN);
    expect(hodans).toMatchObject([{ periodKey: "2026-09", unitCount: 1, totalAmount: RATE, balance: RATE }]);
    expect(h.db.all("ownerInvoiceLine").filter((l) => l.ownerInvoiceId === hodans[0].id)).toMatchObject([{ unitId: flat(8), unitLabel: "8", rate: RATE, amount: RATE }]);
    // The books: one line for Hodan, flat 8, 25. Nothing for flats 1 to 3.
    expect(h.posted.filter((p) => p.ownerId === HODAN)).toEqual([{ ownerId: HODAN, unitIds: [flat(8)], amounts: [RATE] }]);
    expect(h.posted.flatMap((p) => p.unitIds)).not.toContain(flat(1));
    // Zahra, left with flat 7 only, is billed for it at the same rate.
    expect(h.posted.filter((p) => p.ownerId === ZAHRA)).toEqual([{ ownerId: ZAHRA, unitIds: [flat(7)], amounts: [RATE] }]);
  });

  it("New Owner Invoice for Hodan prefills no line; for Zahra, her two flats", async () => {
    const hodan = await draftOwnerInvoice({ companyId: C, ownerId: HODAN, month: "2026-09", scope: null });
    expect(hodan).toMatchObject({ owner: { id: HODAN }, lines: [], unitsWithoutRate: 0 });
    const zahra = await draftOwnerInvoice({ companyId: C, ownerId: ZAHRA, month: "2026-09", scope: null });
    expect(zahra.lines).toMatchObject([{ unitId: flat(7), unitLabel: "7", rate: RATE }, { unitId: flat(8), unitLabel: "8", rate: RATE }]);
  });

  it("a hand-made invoice naming one of the six is REFUSED by name, and nothing is written or posted", async () => {
    const one = await refusal(createOwnerInvoice({ companyId: C, ownerId: HODAN, month: "2026-09", scope: null, lines: [{ unitId: flat(1), rate: 40 }] }));
    expect(one).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(one.message).toBe(
      "Unit 1 is not in Property Management for 2026-09, so no owner service charge is owed for it. An owner is charged because a service was agreed, not because they own the unit. No invoice was created.",
    );
    const two = await refusal(createOwnerInvoice({ companyId: C, ownerId: HODAN, month: "2026-09", scope: null, lines: [{ unitId: flat(1), rate: 40 }, { unitId: flat(3), rate: 40 }] }));
    expect(two.code).toBe(UNIT_NOT_IN_PROPERTY_MANAGEMENT);
    expect(two.message).toContain("Units 1 and 3 are not in Property Management for 2026-09, so no owner service charge is owed for them.");
    // It is the service's own error, so the controller answers { success: false, error, code } with 409.
    await expect(createOwnerInvoice({ companyId: C, ownerId: CALI, month: "2026-09", scope: null, lines: [{ unitId: flat(4), rate: 40 }] })).rejects.toBeInstanceOf(OwnerInvoiceError);
    expect(h.db.all("ownerInvoice")).toEqual([]);
    expect(h.db.all("ownerInvoiceLine")).toEqual([]);
    expect(h.posted).toEqual([]);
  });

  it("the older refusal stands and comes first: a Unit the owner did not own on the first day", async () => {
    const out = await refusal(createOwnerInvoice({ companyId: C, ownerId: HODAN, month: "2026-09", scope: null, lines: [{ unitId: flat(9), rate: 40 }] }));
    expect(out).toMatchObject({ status: 400, message: "1 unit(s) were not owned by Hodan Invented on 2026-09-01" });
  });

  it("a hand-made invoice for a Unit in Property Management is created and posted as before", async () => {
    const inv = await createOwnerInvoice({ companyId: C, ownerId: ZAHRA, month: "2026-09", scope: null, lines: [{ unitId: flat(7), rate: 40 }, { unitId: flat(8), rate: 40 }] });
    expect(inv).toMatchObject({ periodKey: "2026-09", unitCount: 2, totalAmount: 80, balance: 80 });
    expect(h.posted).toMatchObject([{ ownerId: ZAHRA, unitIds: [flat(7), flat(8)], amounts: [40, 40] }]);
  });

  it("the PERIOD's first day decides, not today: a role ended on 1 October is billed for September and not for October", async () => {
    Object.assign(role(7), { effectiveTo: D("2026-10-01") });
    expect((await rowsOf("2026-09")).find((r) => r.owner.id === ZAHRA)).toMatchObject({ unitCount: 2, totalAmount: 50 });
    expect((await rowsOf("2026-10")).find((r) => r.owner.id === ZAHRA)).toMatchObject({ unitCount: 1, totalAmount: 25 });
    const refused = await refusal(createOwnerInvoice({ companyId: C, ownerId: ZAHRA, month: "2026-10", scope: null, lines: [{ unitId: flat(7), rate: RATE }] }));
    expect(refused).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(refused.message).toContain("Unit 7 is not in Property Management for 2026-10");
  });

  it("a role that begins after the period's first day is not billed for that period", async () => {
    // Flat 3 joins Property Management on 15 October: not owed for October (whole-period rule), owed for November.
    h.db.seed("rentalUnit", { companyId: C, unitId: flat(3), effectiveFrom: D("2026-10-15"), effectiveTo: null });
    expect((await rowsOf("2026-10")).map((r) => r.owner.id)).not.toContain(HODAN);
    expect((await rowsOf("2026-11")).find((r) => r.owner.id === HODAN)).toMatchObject({ unitCount: 1, totalAmount: 25, status: "READY" });
  });

  it("an ended period: from the next first day nobody in Dayax is billed; Waberi is", async () => {
    for (let n = 7; n <= 10; n++) Object.assign(role(n), { effectiveTo: D("2026-10-20") });
    Object.assign(attachment(), { effectiveTo: D("2026-10-20"), openSlot: ATTACHMENT });
    expect((await rowsOf("2026-10")).map((r) => r.owner.id)).toEqual([FAARAX, MARYAN, ZAHRA]);
    expect((await rowsOf("2026-11")).map((r) => r.owner.id)).toEqual([MARYAN]);
  });

  it("THE CONTROL: with no period anywhere the run bills by ownership exactly as before, all five owners", async () => {
    neverTicked();
    const preview = await previewOwnerInvoiceGeneration({ companyId: C, month: "2026-09", scope: null });
    expect(preview.rows).toMatchObject([
      { owner: { id: CALI }, unitCount: 3, totalAmount: 75, status: "READY" },
      { owner: { id: FAARAX }, unitCount: 2, totalAmount: 50, status: "READY" },
      { owner: { id: HODAN }, unitCount: 3, totalAmount: 75, status: "READY" },
      { owner: { id: MARYAN }, unitCount: 2, totalAmount: 50, status: "READY" },
      { owner: { id: ZAHRA }, unitCount: 2, totalAmount: 50, status: "READY" },
    ]);
    expect(preview.totals).toMatchObject({ owners: 5, ready: 5, units: 12, amount: 300 });
    const inv = await createOwnerInvoice({ companyId: C, ownerId: HODAN, month: "2026-09", scope: null, lines: [{ unitId: flat(1), rate: 40 }] });
    expect(inv).toMatchObject({ unitCount: 1, totalAmount: 40 });
    expect(h.posted).toMatchObject([{ ownerId: HODAN, unitIds: [flat(1)], amounts: [40] }]);
  });

  it("THE CONTROL beside Dayax: Waberi (no period) is billed by ownership while Dayax is not", async () => {
    const maryan = await draftOwnerInvoice({ companyId: C, ownerId: MARYAN, month: "2026-09", scope: null });
    expect(maryan.lines).toMatchObject([{ unitId: W1 }, { unitId: W2 }]);
    const inv = await createOwnerInvoice({ companyId: C, ownerId: MARYAN, month: "2026-09", scope: null, lines: [{ unitId: W1, rate: 30 }] });
    expect(inv).toMatchObject({ unitCount: 1, totalAmount: 30 });
  });

  it("ledger review F2: a period before the building's first day in Property Management bills nobody in that building", async () => {
    // Every Dayax owner has owned since January in this variant; Dayax joined Property Management on 10 August.
    for (const o of h.db.all("ownership")) if (o.unitId !== W1 && o.unitId !== W2) Object.assign(o, { startDate: D("2026-01-01") });
    // July and August (first day 1 August, before the 10th): no role was in force, so no Dayax row. Waberi is billed.
    expect((await rowsOf("2026-07")).map((r) => r.owner.id)).toEqual([MARYAN]);
    expect((await rowsOf("2026-08")).map((r) => r.owner.id)).toEqual([MARYAN]);
    // From the first period that begins inside the roles, the four are billed and the six are not.
    expect((await rowsOf("2026-09")).map((r) => r.owner.id)).toEqual([FAARAX, MARYAN, ZAHRA]);
    const refused = await refusal(createOwnerInvoice({ companyId: C, ownerId: ZAHRA, month: "2026-07", scope: null, lines: [{ unitId: flat(7), rate: RATE }] }));
    expect(refused).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
  });

  it("ledger review F1: a building ticked for the future bills nobody before its first day, and only the roles from it", async () => {
    Object.assign(attachment(), { effectiveFrom: D("2026-12-01") });
    for (let n = 7; n <= 10; n++) Object.assign(role(n), { effectiveFrom: D("2026-12-01") });
    expect((await rowsOf("2026-11")).map((r) => r.owner.id)).toEqual([MARYAN]);
    expect((await rowsOf("2026-12")).map((r) => r.owner.id)).toEqual([FAARAX, MARYAN, ZAHRA]);
  });
});

describe("brief 17: a letting begins only on a Unit in Property Management", () => {
  const lease = (unitId: string, startDate = "2026-12-01", endDate: string | null = "2027-11-30") =>
    runCreateLeaseTransaction({ companyId: C, unitId, data: { startDate: D(startDate), endDate: endDate ? D(endDate) : null, rentAmount: 550, tenants: [{ tenantId: T_AYAAN, role: "PRIMARY" }] } as never });
  const reserve = (unitId: string, holdUntil = "2026-11-30") =>
    createReservation({ companyId: C, byUserId: null, now: NOW, unitId, personId: P_AYAAN, holdFrom: "2026-11-13", holdUntil, depositMinor: 50_000, moneyAccountId: BANK }, h.db.asGlobalClient as unknown as PmDb);
  const pmDb = () => h.db.asGlobalClient as unknown as PmDb;

  it("a lease on one of the six is refused by name; nothing is written", async () => {
    const out = await refusal(lease(flat(1)));
    expect(out).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(out.message).toBe("Unit 1 is not in Property Management for the days of this lease, so the lease cannot begin on it. Add the unit to Property Management on its building's page for those days first. Nothing was changed.");
    await expect(lease(flat(6))).rejects.toBeInstanceOf(UnitNotInPropertyManagementError);
    expect(h.db.all("lease").map((l) => l.id)).toEqual([L_FLAT7]);
    expect(h.db.all("unitLettingGuard")).toEqual([]);
  });

  it("a lease on a flat in Property Management is made as before", async () => {
    const made = await lease(flat(10));
    expect(made).toMatchObject({ unitId: flat(10), status: "PENDING", rentAmount: 550 });
  });

  it("THE CONTROL: a lease in Waberi (no period) is made as before, and so is one in Dayax once it was never ticked", async () => {
    expect(await lease(W3)).toMatchObject({ unitId: W3, status: "PENDING" });
    neverTicked();
    expect(await lease(flat(1))).toMatchObject({ unitId: flat(1), status: "PENDING" });
  });

  it("a flat whose role has ended is refused; a flat in a building whose period has ended is refused", async () => {
    Object.assign(role(10), { effectiveTo: D("2026-11-01") });
    expect(await refusal(lease(flat(10)))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
    for (let n = 7; n <= 9; n++) Object.assign(role(n), { effectiveTo: D("2026-11-01") });
    Object.assign(attachment(), { effectiveTo: D("2026-11-01"), openSlot: ATTACHMENT });
    expect(await refusal(lease(flat(9)))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
  });

  it("ledger review F1: in a building ticked for the future, a lease or a reservation on one of the six is refused today", async () => {
    Object.assign(attachment(), { effectiveFrom: D("2026-12-01") });
    for (let n = 7; n <= 10; n++) Object.assign(role(n), { effectiveFrom: D("2026-12-01") });
    expect(await refusal(lease(flat(1)))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(await refusal(reserve(flat(3)))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(h.db.all("lease").map((l) => l.id)).toEqual([L_FLAT7]);
    expect(h.db.all("reservation")).toEqual([]);
  });

  it("ledger review F3: a lease is judged on its own days, not on today; it may not run past its flat's role", async () => {
    // Flat 10 leaves Property Management on 1 January 2027. Its role is in force today.
    Object.assign(role(10), { effectiveTo: D("2027-01-01") });
    // A lease that begins after the role has ended, one that runs past it, and an open-ended one: refused.
    expect(await refusal(lease(flat(10), "2027-02-01", "2027-12-31"))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(await refusal(lease(flat(10), "2026-12-01", "2027-11-30"))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
    expect(await refusal(lease(flat(10), "2026-12-01", "2027-01-01"))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
    expect(await refusal(lease(flat(10), "2026-12-01", null))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
    expect(h.db.all("lease").map((l) => l.id)).toEqual([L_FLAT7]);
    // A lease whose last day is the role's last day (31 December) is made.
    expect(await lease(flat(10), "2026-12-01", "2026-12-31")).toMatchObject({ unitId: flat(10), status: "PENDING" });
  });

  it("ledger review F3: a lease back-dated to before its flat's role began is refused; an open-ended lease on an open role is made", async () => {
    expect(await refusal(lease(flat(10), "2026-07-01", "2027-06-30"))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(await lease(flat(10), "2026-08-10", null)).toMatchObject({ unitId: flat(10), status: "PENDING" });
  });

  it("ledger review F1 with F3: in a building ticked for the future, a lease from the role's first day is made and one before it is refused", async () => {
    Object.assign(attachment(), { effectiveFrom: D("2026-12-01") });
    for (let n = 7; n <= 10; n++) Object.assign(role(n), { effectiveFrom: D("2026-12-01") });
    expect(await refusal(lease(flat(10), "2026-11-20", "2027-11-19"))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT });
    expect(await lease(flat(10), "2026-12-01", "2027-11-30")).toMatchObject({ unitId: flat(10), status: "PENDING" });
  });

  it("ledger review F10: the re-check inside the transaction refuses a lease whose flat left Property Management after the first check", async () => {
    h.betweenCheckAndTransaction = () => Object.assign(role(10), { effectiveTo: D("2026-11-01") });
    const out = await refusal(lease(flat(10)));
    expect(out).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(h.db.all("lease").map((l) => l.id)).toEqual([L_FLAT7]);
  });

  it("ledger review F3: a lease is not moved onto a flat whose role ends before the lease does; the days before today are not asked about", async () => {
    // The lease on flat 7 runs 1 September 2026 to 31 August 2027.
    Object.assign(role(8), { effectiveTo: D("2027-01-01") });
    expect(await refusal(changeLeaseUnit({ companyId: C, leaseId: L_FLAT7, newUnitId: flat(8) }))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    // Flat 9's role began on 1 October, after the lease's first day but before today: judged from today, it moves.
    Object.assign(role(9), { effectiveFrom: D("2026-10-01") });
    expect(await changeLeaseUnit({ companyId: C, leaseId: L_FLAT7, newUnitId: flat(9) })).toMatchObject({ unitId: flat(9) });
  });

  it("ledger review F3: a reservation is judged on its hold days; it may not run past the flat's role", async () => {
    // Flat 10 leaves Property Management on 20 November. A hold from today to the 30th runs past it; to the 19th does not.
    Object.assign(role(10), { effectiveTo: D("2026-11-20") });
    expect(await refusal(reserve(flat(10)))).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(h.db.all("reservation")).toEqual([]);
    expect(await reserve(flat(10), "2026-11-19")).toMatchObject({ unitId: flat(10), state: "HELD" });
  });

  it("ledger review F10: a reservation already held on a flat that has since left Property Management is still refunded", async () => {
    const held = await reserve(flat(10));
    Object.assign(role(10), { effectiveTo: D("2026-11-13") });
    const refunded = await refundReservation({ companyId: C, byUserId: null, reservationId: held.id, now: NOW, occurredAt: NOW }, pmDb());
    expect(refunded).toMatchObject({ state: "REFUNDED", depositOutcome: "REFUNDED" });
    expect(h.db.all("account").find((a) => a.id === BANK)).toMatchObject({ balance: 1000 });
  });

  it("ledger review F10: and is still forfeited", async () => {
    const held = await reserve(flat(10));
    Object.assign(role(10), { effectiveTo: D("2026-11-13") });
    const forfeited = await forfeitReservation({ companyId: C, byUserId: null, reservationId: held.id, now: NOW, occurredAt: NOW }, pmDb());
    expect(forfeited).toMatchObject({ state: "FORFEITED", depositOutcome: "FORFEITED" });
  });

  it("a lease moved onto one of the six is refused, and the lease stays where it was", async () => {
    const out = await refusal(changeLeaseUnit({ companyId: C, leaseId: L_FLAT7, newUnitId: flat(2) }));
    expect(out).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(out.message).toContain("Unit 2 is not in Property Management");
    expect(h.db.all("lease").find((l) => l.id === L_FLAT7)).toMatchObject({ unitId: flat(7) });
    // Onto a flat in Property Management it moves, as before.
    expect(await changeLeaseUnit({ companyId: C, leaseId: L_FLAT7, newUnitId: flat(8) })).toMatchObject({ unitId: flat(8) });
  });

  it("a reservation on one of the six is refused before any deposit is taken", async () => {
    const out = await refusal(reserve(flat(3)));
    expect(out).toMatchObject({ code: UNIT_NOT_IN_PROPERTY_MANAGEMENT, status: 409 });
    expect(out.message).toBe("Unit 3 is not in Property Management for the days of this hold, so it cannot be reserved for a tenant. Add the unit to Property Management on its building's page for those days first. No deposit was taken.");
    expect(h.db.all("reservation")).toEqual([]);
    expect(h.db.all("reservationEvent")).toEqual([]);
    expect(h.db.all("account").find((a) => a.id === BANK)).toMatchObject({ balance: 1000 });
  });

  it("THE CONTROL: a reservation in Waberi, and on a Dayax flat in Property Management, is taken as before", async () => {
    expect(await reserve(W3)).toMatchObject({ unitId: W3, state: "HELD", depositMinor: 50_000 });
    expect(await reserve(flat(10))).toMatchObject({ unitId: flat(10), state: "HELD" });
  });
});
