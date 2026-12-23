import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 19 (the owner's ruling of 13 November 2026), CHANGE START DATE:
 *
 *   "A mistyped start with no correction forces people into deleting and recreating, which loses the
 *    history the whole design exists to keep. ... MOVING THE START EARLIER opens days and invalidates
 *    nothing. Allow it. MOVING THE START LATER would strand invoices already raised for days the
 *    service was not running. Refuse it, and name the invoices in the refusal. Record who changed
 *    it, from what, to what, and the reason — and mark the row as a correction, so a reader can tell
 *    a back-dating from an original entry."
 *
 * Dayax: flats 7 to 10. Zahra owns 7 and 8, Faarax 9 and 10; every flat carries a rate. Each test
 * makes its own tick through the real service. FakePrisma with the schema, the real services and the
 * real handler; only the global client is the fake, and the books posting of an issued owner invoice
 * is recorded instead of posted (who is billed is what is under test, not the chart), as in
 * pm-unit-scope.b17.test.ts. The audit row and the alarm row are really written, to the fake. Every
 * name and number is invented.
 *
 * After the ledger review (startdate-ledger-review.md): F1, a role of the period that had already
 * ended before a later start is judged too; F2, the period's own correction is recorded on its Units
 * and the audit row is written inside the transaction; F3, the closed days are read again after the
 * commit and a document found there raises the Company's alarm.
 *
 * NOTE: the fake returns the whole row whatever `select` says, so rows are compared with
 * `toMatchObject`; ids are 24 hex characters because some lookups refuse anything else. Unit
 * numbers sort as text, so "10" comes before "7": lists of Units are compared sorted.
 */

const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  posted: [] as Array<{ ownerId: string; unitIds: string[]; amounts: number[] }>,
  /** Runs once, after the change has committed and before the closed days are read again (ledger review F3). */
  afterCommit: null as null | (() => void),
  /** Runs once, between an Owner Invoice's checks before its transaction and the transaction itself (ledger re-check R1). */
  betweenCheckAndTransaction: null as null | (() => Promise<unknown>),
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
// An Owner Invoice makes sure of its Units' letting guards after its checks and before its
// transaction: the one place a test can commit a start-date change between the two (ledger re-check
// R1), as pm-unit-scope.b17.test.ts does for a Lease.
vi.mock("@/business/pm/reservation/unit-letting-guard", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/business/pm/reservation/unit-letting-guard")>();
  return {
    ...real,
    ensureUnitLettingGuard: async (...args: Parameters<typeof real.ensureUnitLettingGuard>) => {
      await real.ensureUnitLettingGuard(...args);
      const hook = h.betweenCheckAndTransaction;
      h.betweenCheckAndTransaction = null;
      await hook?.();
    },
  };
});
// The read after the commit is the one place a test can put a document that another writer committed
// at the same moment: the fake's transaction would not see it, and neither does MongoDB's.
vi.mock("@/business/pm/building-attachment.service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/business/pm/building-attachment.service")>();
  return {
    ...real,
    documentsStrandedByPmStartChange: async (...args: Parameters<typeof real.documentsStrandedByPmStartChange>) => {
      const hook = h.afterCommit;
      h.afterCommit = null;
      hook?.();
      return real.documentsStrandedByPmStartChange(...args);
    },
  };
});
vi.mock("@/services/books/owner-postings.service", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  postOwnerInvoiceIssued: async (_tx: unknown, input: { invoice: { ownerId: string }; lines: Array<{ amount: number; unitId?: string | null }> }) => {
    h.posted.push({ ownerId: input.invoice.ownerId, unitIds: input.lines.map((l) => l.unitId as string), amounts: input.lines.map((l) => l.amount) });
  },
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { readUnitHistory } from "@/business/core/unit-history.service";
import { rolesFromEvents } from "@/business/core/unit-history-rules";
import { createOwnerInvoice, generateOwnerInvoices, previewOwnerInvoiceGeneration } from "@/services/owner-invoice/owner-invoice.service";
import { changePmBuildingStartHandler } from "./building-attachment.controller";
import { attachPmBuilding, changePmBuildingStart, changePmBuildingUnits, endPmBuilding, readPmBuildingPeriods, type ChangePmBuildingStart } from "./building-attachment.service";
import { pmBuildingStartSchema } from "./building-attachment.validation";
import { attachRentalUnit } from "./rental-unit.service";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const OTHER_COMPANY = hex(0xc9);
const DAYAX = hex(0xb1);
const flat = (n: number) => hex(0x100 + n); // Dayax flats 7 to 10
const ZAHRA = hex(0x0a3);
const FAARAX = hex(0x0a4);
const AHMED = hex(0xad1); // the administrator
/**
 * The building's owner, required with the tick since the owner's ruling of 18 November 2026, 21:10
 * (BUILDINGS-AND-OWNERS section 10): a core Person, and the administrator who recorded it. This
 * suite is about the START of the period, which the owner does not move: a correction re-dates the
 * period row and the units' roles, and the owner period is left exactly as it was.
 */
const OWNER_PERSON = hex(0xd50);
const PM_OWNER_ACTOR = { userId: AHMED, role: "ADMIN", companyId: C };
const PM_OWNER = { ownerPersonId: OWNER_PERSON, actor: PM_OWNER_ACTOR };
const HASSAN = hex(0xad2); // a manager
const BANK = hex(0xe01);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (s: string) => `${s}T00:00:00.000Z`;
const NOW = new Date("2026-11-13T09:00:00Z");
const RATE = 25;
const REASON = "The tick was typed as the wrong day; the agreement says otherwise.";

const sorted = (ids: string[]) => [...ids].sort();
const flats = (...ns: number[]) => ns.map(flat);
const all = (model: string) => h.db.all(model);
const period = () => all("pmBuildingAttachment").find((p) => p.effectiveTo == null)!;
/** The open role of a flat. */
const role = (n: number) => all("rentalUnit").find((r) => r.unitId === flat(n) && r.effectiveTo == null)!;
const startOf = (row: Record<string, unknown>) => (row.effectiveFrom as Date).toISOString();
/** The CORRECTION of a unit's own role (it moved), and the CORRECTION of the building's period (on every unit of the period). */
const corrections = () => all("unitEvent").filter((e) => e.type === "CORRECTION" && e.sourceKind === "PM_RENTAL_UNIT");
const periodCorrections = () => all("unitEvent").filter((e) => e.type === "CORRECTION" && e.sourceKind === "PM_BUILDING_ATTACHMENT");
const takeOut = (on: string, n: number) => h.db.runner.$transaction((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId: DAYAX, effectiveFrom: D(on), detach: [flat(n)], byUserId: AHMED }));
/** The three tables the change writes: a refusal leaves them exactly as they were. */
const written = () => JSON.stringify([all("pmBuildingAttachment"), all("rentalUnit"), all("unitEvent")]);

function world() {
  const fake = new FakePrisma({ schema: true });
  let seq = 0x5000;
  fake.nextId = () => (++seq).toString(16).padStart(24, "0");
  h.db = fake;
  h.posted = [];
  h.afterCommit = null;
  h.betweenCheckAndTransaction = null;
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  fake.seed("booksSettings", { companyId: C, booksStartDate: D("2026-01-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  fake.seed("account", { id: BANK, companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  fake.seed("building", { id: DAYAX, companyId: C, name: "Dayax", isDeleted: false });
  fake.seed("person", { id: OWNER_PERSON, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  const owner = (id: string, name: string) =>
    fake.seed("user", { id, companyId: C, role: "PROPERTY_OWNER", name, email: `${name.split(" ")[0].toLowerCase()}@example.test`, phone: null, password: "x", isActive: true, isDeleted: false });
  owner(ZAHRA, "Zahra Invented");
  owner(FAARAX, "Faarax Invented");
  for (let n = 7; n <= 10; n++) {
    fake.seed("unit", { id: flat(n), companyId: C, buildingId: DAYAX, unitNumber: String(n), floorNumber: 1, unitType: "Other", isDeleted: false });
    // Every flat carries a rate and an owner who has held it since August: only the role decides.
    fake.seed("rentalProfile", { companyId: C, unitId: flat(n), status: "AVAILABLE", serviceChargeOverride: RATE });
    fake.seed("ownership", { companyId: C, unitId: flat(n), ownerId: n <= 8 ? ZAHRA : FAARAX, startDate: D("2026-08-10"), endDate: null, isActive: true, isDeleted: false });
  }
  return fake;
}

/** The Property Management tick, through the real service. */
const tick = (from: string, ...ns: number[]) => h.db.runner.$transaction((tx) => attachPmBuilding(tx, { owner: PM_OWNER, companyId: C, buildingId: DAYAX, effectiveFrom: D(from), unitIds: flats(...ns), byUserId: AHMED }));
/** A Unit added later under the open period, through the real service. */
const addLater = (from: string, n: number) => h.db.runner.$transaction((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId: DAYAX, effectiveFrom: D(from), attach: [flat(n)], byUserId: AHMED }));

const ADMIN_ACTOR = { userId: AHMED, role: "ADMIN", companyId: C, name: "Ahmed" };
/** The change itself, through the real service in a transaction, as the administrator unless told otherwise. */
const move = (to: string, extra: Partial<ChangePmBuildingStart> = {}) =>
  h.db.runner.$transaction((tx) => changePmBuildingStart(tx, { companyId: C, buildingId: DAYAX, effectiveFrom: D(to), reason: REASON, actor: ADMIN_ACTOR, ...extra }));

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; statusCode?: number; name: string; message: string; details?: Record<string, unknown> };
    return { code: err.code ?? err.name, status: err.statusCode, message: err.message, details: err.details };
  }
  return { code: "OK", status: 200, message: "", details: undefined };
};

type Body = { success: boolean; data?: Record<string, unknown>; error?: unknown; code?: string; details?: Record<string, unknown> };

/** One request through the handler. `manager: true` is Hassan, who is not the administrator. */
function call(body: Record<string, unknown>, opts: { manager?: boolean; buildingId?: string } = {}) {
  let status = 200;
  let answer = {} as Body;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: Body) {
      answer = b;
      return res;
    },
  };
  const req = {
    params: { buildingId: opts.buildingId ?? DAYAX },
    query: {},
    body,
    user: opts.manager ? { id: HASSAN, email: "hassan@example.test", companyId: C, role: "MANAGER", name: "Hassan" } : { id: AHMED, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve(changePmBuildingStartHandler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body: answer }));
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

describe("brief 19: moving the start EARLIER opens days and is allowed", () => {
  it("a building ticked from 1 December is moved to 1 November, and the November charge run then bills its units", async () => {
    await tick("2026-12-01", 7, 8, 9);
    await addLater("2026-12-10", 10);
    // Before: November bills nobody. The roles begin in December.
    expect((await previewOwnerInvoiceGeneration({ companyId: C, month: "2026-11", scope: null })).rows.map((r) => r.owner.id)).toEqual([]);

    const result = await move("2026-11-01");
    expect(result).toMatchObject({ correction: true, direction: "EARLIER", reason: REASON, moved: flats(7, 8, 9), kept: [flat(10)] });
    expect(result.previousEffectiveFrom.toISOString()).toBe(iso("2026-12-01"));
    expect(result.effectiveFrom.toISOString()).toBe(iso("2026-11-01"));
    expect(result.attachment).toMatchObject({ id: period().id, effectiveTo: null, openSlot: "OPEN", attachedByUserId: AHMED });

    // The same period row and the same role rows, re-dated: nothing was deleted or made again.
    expect(all("pmBuildingAttachment")).toHaveLength(1);
    expect(startOf(period())).toBe(iso("2026-11-01"));
    expect(all("rentalUnit")).toHaveLength(4);
    for (const n of [7, 8, 9]) expect(startOf(role(n)), `flat ${n}`).toBe(iso("2026-11-01"));

    // The run for November now bills the three flats that moved, to the owners who held them, and
    // not flat 10, whose own role still begins on 10 December.
    const out = await generateOwnerInvoices({ companyId: C, month: "2026-11", scope: null, createdById: null });
    expect(out.skipped).toEqual([]);
    expect(out.created.map((c) => c.ownerName)).toEqual(["Faarax Invented", "Zahra Invented"]);
    expect(out.created).toMatchObject([{ totalAmount: RATE }, { totalAmount: 2 * RATE }]);
    expect(sorted(all("ownerInvoiceLine").map((l) => l.unitId as string))).toEqual(sorted(flats(7, 8, 9)));
    expect(sorted(h.posted.flatMap((p) => p.unitIds))).toEqual(sorted(flats(7, 8, 9)));
    expect(h.posted.flatMap((p) => p.amounts)).toEqual([RATE, RATE, RATE]);
  });

  it("a unit added later keeps its own date, and so does a unit that came in before the building did", async () => {
    // Flat 9 came into Property Management on its own in October (a sale handover's role).
    fake().seed("rentalUnit", { companyId: C, unitId: flat(9), effectiveFrom: D("2026-10-05"), effectiveTo: null });
    await tick("2026-12-01", 7, 8, 9); // 9 is already in: left as it is
    await addLater("2026-12-10", 10);

    const result = await move("2026-11-01");
    expect(result.moved).toEqual(flats(7, 8));
    expect(sorted(result.kept)).toEqual(sorted(flats(9, 10)));
    expect(startOf(role(7))).toBe(iso("2026-11-01"));
    expect(startOf(role(8))).toBe(iso("2026-11-01"));
    expect(startOf(role(9))).toBe(iso("2026-10-05"));
    expect(startOf(role(10))).toBe(iso("2026-12-10"));
    // Only the roles that moved have a correction.
    expect(sorted(corrections().map((e) => e.unitId as string))).toEqual(sorted(flats(7, 8)));
  });

  it("a role ticked with the building and since ended moves with it too; its end is not touched", async () => {
    await tick("2026-12-01", 7, 8);
    await h.db.runner.$transaction((tx) => changePmBuildingUnits(tx, { companyId: C, buildingId: DAYAX, effectiveFrom: D("2026-12-20"), detach: [flat(8)], byUserId: AHMED }));
    const result = await move("2026-11-01");
    expect(result.moved).toEqual(flats(7, 8));
    const ended = all("rentalUnit").find((r) => r.unitId === flat(8))!;
    expect(startOf(ended)).toBe(iso("2026-11-01"));
    expect((ended.effectiveTo as Date).toISOString()).toBe(iso("2026-12-20"));
  });

  it("is refused where it would run back into an earlier closed period of the building, with the existing code and words", async () => {
    // Dayax was in Property Management once before, from 1 June to 1 September.
    const old = fake().seed("pmBuildingAttachment", { companyId: C, buildingId: DAYAX, effectiveFrom: D("2026-06-01"), effectiveTo: D("2026-09-01"), openSlot: "closed" });
    Object.assign(old, { openSlot: old.id });
    fake().seed("rentalUnit", { companyId: C, unitId: flat(7), effectiveFrom: D("2026-06-01"), effectiveTo: D("2026-09-01") });
    await tick("2026-12-01", 7, 8);
    const before = written();

    const r = await refusal(move("2026-08-15"));
    expect(r).toMatchObject({ code: "ATTACH_INSIDE_PAST_PERIOD", message: "This building was in Property Management until a later date. Choose a date on or after that period ended." });
    expect(written()).toBe(before);

    // The day the old period ended is the earliest possible date here, and it is accepted.
    const ok = await move("2026-09-01");
    expect(ok).toMatchObject({ direction: "EARLIER", moved: flats(7, 8) });
    expect(startOf(period())).toBe(iso("2026-09-01"));
  });

  it("is refused, by unit, where a unit that would move has an earlier role of its own that ended later", async () => {
    // Flat 8 was in Property Management on its own from 1 October to 10 November.
    fake().seed("rentalUnit", { companyId: C, unitId: flat(8), effectiveFrom: D("2026-10-01"), effectiveTo: D("2026-11-10") });
    await tick("2026-12-01", 7, 8);
    const before = written();

    const r = await refusal(move("2026-11-01"));
    expect(r).toMatchObject({ code: "ATTACH_INSIDE_PAST_PERIOD", message: "Unit 8 was in Property Management until a later date. Choose a date on or after that period ended. Nothing was changed." });
    expect(written()).toBe(before);
    expect(await move("2026-11-10")).toMatchObject({ moved: flats(7, 8) });
  });

  it("no ownership test is added: the start may be earlier than any ownership, and the run still bills only owners who held the unit", async () => {
    await tick("2026-12-01", 7);
    await move("2026-03-01");
    expect(startOf(role(7))).toBe(iso("2026-03-01"));
    // Zahra has owned flat 7 since 10 August: July is billed to nobody, September to her.
    expect((await previewOwnerInvoiceGeneration({ companyId: C, month: "2026-07", scope: null })).rows).toEqual([]);
    expect((await previewOwnerInvoiceGeneration({ companyId: C, month: "2026-09", scope: null })).rows.map((r) => r.owner.id)).toEqual([ZAHRA]);
  });
});

describe("brief 19: moving the start LATER is refused while anything already raised stands on the days it would close", () => {
  it("an Owner Invoice for the month is named, by number, and nothing is changed; once cancelled it no longer blocks", async () => {
    await tick("2026-11-01", 7, 8, 9);
    await generateOwnerInvoices({ companyId: C, month: "2026-11", scope: null, createdById: null });
    const numberOf = (ownerId: string) => all("ownerInvoice").find((i) => i.ownerId === ownerId)!.invoiceNumber as string;
    const before = written();

    const r = await refusal(move("2026-11-15"));
    expect(r.code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    expect(r.status).toBe(409);
    expect(r.message).toBe(
      `The start date cannot be moved later, to 2026-11-15: 3 documents already stand on days before it that would no longer be in Property Management: ` +
        `Owner Invoice ${numberOf(ZAHRA)} (Unit 7, 2026-11), Owner Invoice ${numberOf(ZAHRA)} (Unit 8, 2026-11) and Owner Invoice ${numberOf(FAARAX)} (Unit 9, 2026-11). ` +
        `No later start date is possible unless they are cancelled or reversed. Nothing was changed.`,
    );
    expect(r.details).toMatchObject({
      effectiveFrom: iso("2026-11-01"),
      requested: iso("2026-11-15"),
      latestAllowed: iso("2026-11-01"),
      count: 3,
      documents: [
        { kind: "OWNER_INVOICE", number: numberOf(ZAHRA), unitId: flat(7), unitNumber: "7", firstDay: iso("2026-11-01") },
        { kind: "OWNER_INVOICE", number: numberOf(ZAHRA), unitId: flat(8), unitNumber: "8" },
        { kind: "OWNER_INVOICE", number: numberOf(FAARAX), unitId: flat(9), unitNumber: "9" },
      ],
    });
    expect(written()).toBe(before);

    // A cancelled Owner Invoice stands on nothing.
    for (const invoice of all("ownerInvoice")) Object.assign(invoice, { status: "CANCELLED" });
    expect(await move("2026-11-15")).toMatchObject({ direction: "LATER" });
    expect(startOf(period())).toBe(iso("2026-11-15"));
  });

  it("an Owner Invoice for a month that begins on or after the new start does not block; one day later and it does", async () => {
    await tick("2026-10-01", 7, 8, 9);
    await generateOwnerInvoices({ companyId: C, month: "2026-11", scope: null, createdById: null });
    expect(all("ownerInvoice")).toHaveLength(2);
    // November's charge is owed for 1 November. A start of 2 November would close that day.
    expect((await refusal(move("2026-11-02"))).code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    // A start of 1 November closes October only, and nothing was raised for October.
    expect(await move("2026-11-01")).toMatchObject({ direction: "LATER", moved: flats(7, 8, 9) });
    expect(startOf(period())).toBe(iso("2026-11-01"));
  });

  it("a rent invoice is named by number; a cancelled one and one for later days are not", async () => {
    await tick("2026-11-01", 7, 8);
    const invoice = { companyId: C, invoiceDate: D("2026-11-01"), dueDate: D("2026-11-05"), totalAmount: 400, isDeleted: false };
    fake().seed("invoice", { ...invoice, unitId: flat(7), invoiceNumber: "INV-26-000001", balance: 400, status: "PENDING", periodStartDate: D("2026-11-01"), periodEndDate: D("2026-11-30") });
    fake().seed("invoice", { ...invoice, unitId: flat(8), invoiceNumber: "INV-26-000002", balance: 400, status: "CANCELLED", periodStartDate: D("2026-11-01"), periodEndDate: D("2026-11-30") });
    fake().seed("invoice", { ...invoice, unitId: flat(8), invoiceNumber: "INV-26-000003", balance: 0, status: "PAID", periodStartDate: D("2026-12-01"), periodEndDate: D("2026-12-31") });

    const r = await refusal(move("2026-11-15"));
    expect(r.code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    expect(r.message).toBe(
      "The start date cannot be moved later, to 2026-11-15: a document already stands on days before it that would no longer be in Property Management: " +
        "invoice INV-26-000001 (Unit 7). No later start date is possible unless it is cancelled or reversed. Nothing was changed.",
    );
    expect(r.details).toMatchObject({ count: 1, documents: [{ kind: "RENT_INVOICE", number: "INV-26-000001", unitNumber: "7" }] });
  });

  it("a lease whose days fall in them is named; the refusal says the latest date that is possible, and that date is accepted", async () => {
    await tick("2026-11-01", 7, 8);
    fake().seed("lease", { companyId: C, unitId: flat(7), startDate: D("2026-11-05"), endDate: null, rentAmount: 400, status: "ACTIVE", occupantType: "TENANT", isDeleted: false });
    // A cancelled lease never ran: it does not count.
    fake().seed("lease", { companyId: C, unitId: flat(8), startDate: D("2026-11-02"), endDate: null, rentAmount: 300, status: "CANCELLED", occupantType: "TENANT", isDeleted: false });
    const before = written();

    const r = await refusal(move("2026-11-10"));
    expect(r.code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    expect(r.message).toBe(
      "The start date cannot be moved later, to 2026-11-10: a document already stands on days before it that would no longer be in Property Management: " +
        "the lease on Unit 7 from 2026-11-05. Cancel or reverse it first where that is possible, or choose a start date on or before 2026-11-05. Nothing was changed.",
    );
    expect(r.details).toMatchObject({ count: 1, latestAllowed: iso("2026-11-05"), documents: [{ kind: "LEASE", unitId: flat(7), firstDay: iso("2026-11-05") }] });
    expect(written()).toBe(before);

    // The lease begins on 5 November: a start of 5 November closes no day of it.
    expect(await move("2026-11-05")).toMatchObject({ direction: "LATER", moved: flats(7, 8) });
  });

  it("a lease that ran on those days and has since been terminated still counts", async () => {
    await tick("2026-11-01", 7);
    fake().seed("lease", { companyId: C, unitId: flat(7), contractNumber: "LC-0042", startDate: D("2026-11-02"), endDate: D("2026-11-08"), moveOutDate: D("2026-11-08"), terminatedAt: D("2026-11-08"), rentAmount: 400, status: "TERMINATED", occupantType: "TENANT", isDeleted: false });
    const r = await refusal(move("2026-11-12"));
    expect(r.code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    expect(r.message).toContain("lease LC-0042 (Unit 7, from 2026-11-02)");
  });

  it("every kind is checked and named: five in the sentence, the rest counted", async () => {
    await tick("2026-11-01", 7, 8, 9);
    const LEASE = hex(0xf07);
    const EXPENSE = hex(0xe07);
    const USAGE = hex(0xe08);
    fake().seed("invoice", { companyId: C, unitId: flat(7), invoiceNumber: "INV-26-000001", invoiceDate: D("2026-11-05"), dueDate: D("2026-11-10"), totalAmount: 400, balance: 400, status: "PENDING", periodStartDate: D("2026-11-05"), periodEndDate: D("2026-12-04"), isDeleted: false });
    fake().seed("lease", { id: LEASE, companyId: C, unitId: flat(7), contractNumber: "LC-0042", startDate: D("2026-11-05"), endDate: null, rentAmount: 400, status: "ACTIVE", occupantType: "TENANT", isDeleted: false });
    fake().seed("rentSchedule", { companyId: C, leaseId: LEASE, periodStartDate: D("2026-11-05"), periodEndDate: D("2026-12-04"), dueDate: D("2026-11-05"), expectedAmount: 400, paidAmount: 0, status: "PENDING", isDeleted: false });
    fake().seed("rentSchedule", { companyId: C, leaseId: LEASE, periodStartDate: D("2026-12-05"), periodEndDate: D("2027-01-04"), dueDate: D("2026-12-05"), expectedAmount: 400, paidAmount: 0, status: "PENDING", isDeleted: false });
    fake().seed("reservation", { companyId: C, unitId: flat(9), personId: hex(0xd01), state: "HELD", holdFrom: D("2026-11-06"), holdUntil: D("2026-11-08"), depositMinor: 5000, currency: "USD", depositAccountId: BANK, depositReceivedAt: NOW, stateChangedAt: NOW, version: 0 });
    // A refunded reservation was undone: it does not count.
    fake().seed("reservation", { companyId: C, unitId: flat(8), personId: hex(0xd01), state: "REFUNDED", holdFrom: D("2026-11-02"), holdUntil: D("2026-11-03"), depositMinor: 5000, currency: "USD", depositAccountId: BANK, depositReceivedAt: NOW, stateChangedAt: NOW, version: 1 });
    // An Expense charged to flat 7's owner on 3 November, and a Supply usage charged to flat 8's on the 4th.
    fake().seed("expense", { id: EXPENSE, companyId: C, title: "Plumbing", amount: 40, expenseDate: D("2026-11-03"), buildingId: DAYAX, unitId: flat(7), isOwnerChargeable: true });
    fake().seed("ownerLedgerTransaction", { companyId: C, ownerId: ZAHRA, unitId: flat(7), type: "OWNER_CHARGE", amount: 40, runningBalance: -40, referenceType: "EXPENSE", referenceId: EXPENSE, isDeleted: false });
    fake().seed("inventoryUsage", { id: USAGE, companyId: C, quantityUsed: 1, balanceAfter: 0, usedAt: new Date("2026-11-04T08:00:00Z"), unitId: flat(8), chargedToOwner: true });
    fake().seed("ownerLedgerTransaction", { companyId: C, ownerId: ZAHRA, unitId: flat(8), type: "OWNER_CHARGE", amount: 12, runningBalance: -52, referenceType: "SUPPLY_USAGE", referenceId: USAGE, isDeleted: false });
    // An Owner Charge that was reversed on the ledger does not count.
    fake().seed("ownerLedgerTransaction", { companyId: C, ownerId: FAARAX, unitId: flat(9), type: "OWNER_CHARGE", amount: 9, runningBalance: 0, referenceType: "EXPENSE", referenceId: hex(0xe09), isDeleted: true });
    const before = written();

    const r = await refusal(move("2026-11-20"));
    expect(r.code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    expect(r.message).toBe(
      "The start date cannot be moved later, to 2026-11-20: 6 documents already stand on days before it that would no longer be in Property Management: " +
        'invoice INV-26-000001 (Unit 7), lease LC-0042 (Unit 7, from 2026-11-05), the reservation on Unit 9 from 2026-11-06 to 2026-11-08, the owner-charged expense "Plumbing" of 2026-11-03 (Unit 7), ' +
        "the supply usage charged to the owner on 2026-11-04 (Unit 8) and 1 more. Cancel or reverse them first where that is possible, or choose a start date on or before 2026-11-03. Nothing was changed.",
    );
    expect((r.details!.documents as Array<{ kind: string; label: string }>).map((d) => d.kind)).toEqual(["RENT_INVOICE", "LEASE", "RESERVATION", "OWNER_CHARGED_EXPENSE", "OWNER_CHARGED_SUPPLY_USAGE", "RENT_SCHEDULE"]);
    expect((r.details!.documents as Array<{ kind: string; label: string }>)[5].label).toBe("the rent schedule for 2026-11-05 to 2026-12-04 (Unit 7)");
    expect(r.details).toMatchObject({ count: 6, latestAllowed: iso("2026-11-03") });
    expect(written()).toBe(before);

    // 3 November is the latest start those documents allow, and it is accepted.
    expect(await move("2026-11-03")).toMatchObject({ direction: "LATER" });
  });

  it("with nothing in the way it is allowed; a unit added later keeps its date until the new start would pass it", async () => {
    await tick("2026-11-01", 7, 8);
    await addLater("2026-11-20", 10);

    const first = await move("2026-11-10");
    expect(first).toMatchObject({ direction: "LATER", moved: flats(7, 8), kept: [flat(10)] });
    expect(startOf(period())).toBe(iso("2026-11-10"));
    expect(startOf(role(7))).toBe(iso("2026-11-10"));
    expect(startOf(role(8))).toBe(iso("2026-11-10"));
    expect(startOf(role(10))).toBe(iso("2026-11-20"));
    // Guarded as a letting is: each Unit whose days closed had its letting guard claimed in the transaction.
    expect(sorted(all("unitLettingGuard").map((g) => `${g.id}:${g.version}`))).toEqual(sorted(flats(7, 8).map((id) => `${id}:1`)));

    // 25 November passes flat 10's own 20 November: it moves to the new start with the others.
    const second = await move("2026-11-25");
    expect(sorted(second.moved)).toEqual(sorted(flats(7, 8, 10)));
    expect(second.kept).toEqual([]);
    for (const n of [7, 8, 10]) expect(startOf(role(n)), `flat ${n}`).toBe(iso("2026-11-25"));
    // Two corrections each for 7 and 8, one for 10; every row is still there.
    expect(corrections()).toHaveLength(5);
    expect(all("rentalUnit")).toHaveLength(3);
  });

  it("ledger review F1: an invoice raised on a role that had already ended before the new start is named, and the move is refused", async () => {
    // Flats 8 and 9 are ticked on 1 November; flat 8 is taken out on the 6th. November is then billed:
    // flat 8 held its role on 1 November, so its owner is invoiced, under the same mistyped tick.
    await tick("2026-11-01", 8, 9);
    await takeOut("2026-11-06", 8);
    await generateOwnerInvoices({ companyId: C, month: "2026-11", scope: null, createdById: null });
    const zahras = all("ownerInvoice").find((i) => i.ownerId === ZAHRA)!;
    expect(all("ownerInvoiceLine").filter((l) => l.ownerInvoiceId === zahras.id).map((l) => l.unitId)).toEqual([flat(8)]);
    // Only flat 8's invoice is left standing: the refusal below is about the ended role alone.
    Object.assign(all("ownerInvoice").find((i) => i.ownerId === FAARAX)!, { status: "CANCELLED" });
    const before = written();

    const r = await refusal(move("2026-11-10"));
    expect(r.code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    expect(r.message).toBe(
      "The start date cannot be moved later, to 2026-11-10: a document already stands on days before it that would no longer be in Property Management: " +
        `Owner Invoice ${zahras.invoiceNumber} (Unit 8, 2026-11). No later start date is possible unless it is cancelled or reversed. Nothing was changed.`,
    );
    expect(r.details).toMatchObject({ count: 1, documents: [{ kind: "OWNER_INVOICE", number: zahras.invoiceNumber, unitId: flat(8), unitNumber: "8", firstDay: iso("2026-11-01") }] });
    expect(written()).toBe(before);
  });

  it("ledger review F1: with nothing standing on it, an ended role of the period still refuses the later start, by unit, and is not touched", async () => {
    await tick("2026-11-01", 7, 8);
    await takeOut("2026-11-06", 8);
    const before = written();

    const r = await refusal(move("2026-11-10"));
    expect(r).toMatchObject({
      code: "START_MOVE_CLOSES_ENDED_ROLE",
      status: 409,
      message:
        "The start date cannot be moved later, to 2026-11-10: Unit 8 (in from 2026-11-01, out on 2026-11-06) was in Property Management on days before it. " +
        "A unit's ended time in Property Management is never deleted or shortened to make room. No later start date is possible for this period. To start later instead, end this building's period and tick it again from the later date: that keeps the ended time on record and leaves an honest gap, rather than rewriting it. Every letting on the building must be settled before its period can end. Nothing was changed.",
    });
    expect(r.details).toMatchObject({
      effectiveFrom: iso("2026-11-01"),
      requested: iso("2026-11-10"),
      latestAllowed: iso("2026-11-01"),
      units: [{ unitId: flat(8), unitNumber: "8", effectiveFrom: iso("2026-11-01"), effectiveTo: iso("2026-11-06") }],
    });
    expect(written()).toBe(before);
    const ended = all("rentalUnit").find((x) => x.unitId === flat(8))!;
    expect(startOf(ended)).toBe(iso("2026-11-01"));
    expect((ended.effectiveTo as Date).toISOString()).toBe(iso("2026-11-06"));
    // Through the handler: the same answer, with the code, and no audit row.
    const out = await call({ effectiveFrom: "2026-11-10", reason: REASON });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({ success: false, code: "START_MOVE_CLOSES_ENDED_ROLE", details: { units: [{ unitNumber: "8" }] } });
    expect(all("auditLog")).toEqual([]);
  });

  it("ledger review F1: an ended role of a unit added later says the latest start that is possible, and that start is accepted", async () => {
    await tick("2026-11-01", 7, 8);
    await addLater("2026-11-12", 10);
    await takeOut("2026-11-15", 10);

    const r = await refusal(move("2026-11-20"));
    expect(r.code).toBe("START_MOVE_CLOSES_ENDED_ROLE");
    expect(r.message).toBe(
      "The start date cannot be moved later, to 2026-11-20: Unit 10 (in from 2026-11-12, out on 2026-11-15) was in Property Management on days before it. " +
        "A unit's ended time in Property Management is never deleted or shortened to make room. Choose a start date on or before 2026-11-12. To start later instead, end this building's period and tick it again from the later date: that keeps the ended time on record and leaves an honest gap, rather than rewriting it. Every letting on the building must be settled before its period can end. Nothing was changed.",
    );
    // 12 November puts no day of flat 10's ended role before the period.
    expect(await move("2026-11-12")).toMatchObject({ direction: "LATER", moved: flats(7, 8) });
    const ended = all("rentalUnit").find((x) => x.unitId === flat(10))!;
    expect(startOf(ended)).toBe(iso("2026-11-12"));
    expect((ended.effectiveTo as Date).toISOString()).toBe(iso("2026-11-15"));
  });
});

describe("brief 19: what is refused whatever the direction", () => {
  it("the same date, a building with no period, and a period that has ended", async () => {
    expect(await refusal(move("2026-11-01"))).toMatchObject({ code: "NOT_ATTACHED", message: "This building is not in Property Management." });
    await tick("2026-12-01", 7);
    const before = written();
    expect(await refusal(move("2026-12-01"))).toMatchObject({
      code: "START_DATE_UNCHANGED",
      status: 409,
      message: "This building's period in Property Management already starts on 2026-12-01. Nothing was changed.",
    });
    expect(written()).toBe(before);

    Object.assign(period(), { effectiveTo: D("2026-12-20"), openSlot: "ended" });
    expect(await refusal(move("2026-11-01"))).toMatchObject({ code: "ALREADY_DETACHED", message: "This building's period in Property Management has already ended." });
  });

  it("a reason is required: empty, blank or too long is refused by the body and again by the service", async () => {
    const ok = pmBuildingStartSchema.safeParse({ effectiveFrom: "2026-11-01", reason: "  typed wrongly  " });
    expect(ok.success && ok.data.reason).toBe("typed wrongly");
    expect(ok.success && ok.data.effectiveFrom.toISOString()).toBe(iso("2026-11-01"));
    for (const reason of [undefined, "", "   ", 7, "x".repeat(501)]) expect(pmBuildingStartSchema.safeParse({ effectiveFrom: "2026-11-01", reason }).success, String(reason).slice(0, 12)).toBe(false);
    expect(pmBuildingStartSchema.safeParse({ effectiveFrom: "2026-11-01", reason: "x".repeat(500) }).success).toBe(true);
    expect(pmBuildingStartSchema.safeParse({ effectiveFrom: "2026-11-01T10:00:00Z", reason: "typed wrongly" }).success).toBe(false);
    expect(pmBuildingStartSchema.safeParse({ effectiveFrom: "2026-02-31", reason: "typed wrongly" }).success).toBe(false);
    expect(pmBuildingStartSchema.safeParse({ reason: "typed wrongly" }).success).toBe(false);

    // A job that calls the service without the route is held to the same rule.
    await tick("2026-12-01", 7);
    const before = written();
    for (const reason of ["", "   ", "x".repeat(501)]) {
      expect(await refusal(move("2026-11-01", { reason }))).toMatchObject({ code: "REASON_REQUIRED", message: "Give the reason for changing the start date (at most 500 characters)." });
    }
    expect(written()).toBe(before);
  });

  it("only this company's administrator: a manager, and another company's administrator, are refused in the service", async () => {
    await tick("2026-12-01", 7);
    const before = written();
    const words = "Only the company's administrator can change the start date of a period in Property Management.";
    expect(await refusal(move("2026-11-01", { actor: { userId: HASSAN, role: "MANAGER", companyId: C, name: "Hassan" } }))).toMatchObject({ code: "NOT_COMPANY_ADMIN", status: 403, message: words });
    expect(await refusal(move("2026-11-01", { actor: { userId: AHMED, role: "ADMIN", companyId: OTHER_COMPANY, name: "Ahmed" } }))).toMatchObject({ code: "NOT_COMPANY_ADMIN", status: 403 });
    expect(await refusal(move("2026-11-01", { actor: { userId: AHMED, role: "ADMIN", companyId: null } }))).toMatchObject({ code: "NOT_COMPANY_ADMIN" });
    // And a building of another company is not found at all.
    expect((await refusal(move("2026-11-01", { companyId: OTHER_COMPANY, actor: { userId: AHMED, role: "ADMIN", companyId: OTHER_COMPANY } }))).code).toBe("BuildingNotFoundError");
    expect(written()).toBe(before);
  });
});

describe("brief 19: the record says who, from what, to what and why, and is marked as a correction", () => {
  it("through the handler: a CORRECTION per unit moved, the period's own CORRECTION on every unit of the period, the original entries untouched, and an audit row marked CORRECTION written in the transaction", async () => {
    await tick("2026-12-01", 7, 8, 9);
    await addLater("2026-12-10", 10);
    const originals = JSON.stringify(all("unitEvent"));
    const attachmentId = period().id as string;

    const out = await call({ effectiveFrom: "2026-11-01", reason: `  ${REASON}  ` });
    expect(out.status).toBe(200);
    expect(out.body.success).toBe(true);
    expect(out.body.data).toMatchObject({ correction: true, direction: "EARLIER", reason: REASON, moved: flats(7, 8, 9), kept: [flat(10)], warnings: [] });
    expect(sorted(out.body.data!.recordedOn as string[])).toEqual(sorted(flats(7, 8, 9, 10)));
    expect(out.body.data).not.toHaveProperty("closed");
    expect((out.body.data!.previousEffectiveFrom as Date).toISOString()).toBe(iso("2026-12-01"));
    expect((out.body.data!.effectiveFrom as Date).toISOString()).toBe(iso("2026-11-01"));
    expect((out.body.data!.attachment as { id: string }).id).toBe(attachmentId);

    // The original entries are exactly as they were written: nothing is edited or removed.
    expect(JSON.stringify(all("unitEvent").filter((e) => e.type !== "CORRECTION"))).toBe(originals);
    // One CORRECTION per unit that moved, in the role's own stream.
    expect(sorted(corrections().map((e) => e.unitId as string))).toEqual(sorted(flats(7, 8, 9)));
    const event = corrections().find((e) => e.unitId === flat(7))!;
    expect(event).toMatchObject({ type: "CORRECTION", origin: "RECORDED", module: "pm", sourceKind: "PM_RENTAL_UNIT", sourceRef: role(7).id, companyId: C, personIds: [] });
    expect((event.occurredOn as Date).toISOString()).toBe(NOW.toISOString());
    expect(event.summary).toEqual({
      text: `Correction: attached as rental unit from 2026-11-01, not from 2026-12-01. Reason: ${REASON}`,
      names: [],
      facts: {
        type: "CORRECTION",
        role: "PM_RENTAL_UNIT",
        effectiveFrom: iso("2026-11-01"),
        effectiveTo: null,
        correction: { field: "effectiveFrom", from: iso("2026-12-01"), to: iso("2026-11-01"), reason: REASON, byUserId: AHMED, byUserName: "Ahmed" },
      },
      context: { buildingAttachmentId: attachmentId, correction: true },
    });

    // Ledger review F2: the period's own correction, on every unit of the period, moved or not.
    expect(sorted(periodCorrections().map((e) => e.unitId as string))).toEqual(sorted(flats(7, 8, 9, 10)));
    for (const e of periodCorrections()) expect(e).toMatchObject({ type: "CORRECTION", origin: "RECORDED", module: "pm", sourceKind: "PM_BUILDING_ATTACHMENT", sourceRef: attachmentId, companyId: C });
    expect(periodCorrections().find((e) => e.unitId === flat(7))!.summary).toEqual({
      text: `Correction: this building's period in Property Management starts on 2026-11-01, not on 2026-12-01. This unit's own start moved with it. Reason: ${REASON}`,
      names: [],
      facts: {
        type: "CORRECTION",
        buildingRole: "PM_BUILDING_ATTACHMENT",
        correction: { of: "BUILDING_PERIOD", field: "effectiveFrom", from: iso("2026-12-01"), to: iso("2026-11-01"), reason: REASON, unitRoleMoved: true, byUserId: AHMED, byUserName: "Ahmed" },
      },
    });
    expect(periodCorrections().find((e) => e.unitId === flat(10))!.summary).toMatchObject({
      text: `Correction: this building's period in Property Management starts on 2026-11-01, not on 2026-12-01. This unit's own dates are unchanged. Reason: ${REASON}`,
      facts: { correction: { unitRoleMoved: false } },
    });

    // The audit row: a distinct action, the old start, and who, from, to and why.
    expect(all("auditLog")).toHaveLength(1);
    expect(all("auditLog")[0]).toMatchObject({
      action: "CORRECTION",
      entityType: "PM_BUILDING_ATTACHMENT",
      entityId: attachmentId,
      oldData: { effectiveFrom: iso("2026-12-01") },
      newData: { correction: true, direction: "EARLIER", previousEffectiveFrom: iso("2026-12-01"), effectiveFrom: iso("2026-11-01"), reason: REASON },
      metadata: { correction: true, field: "effectiveFrom", from: iso("2026-12-01"), to: iso("2026-11-01"), reason: REASON, direction: "EARLIER", movedUnitIds: flats(7, 8, 9) },
      description: `Correction: the start of the building's period in Property Management changed from 2026-12-01 to 2026-11-01 (3 units moved with it). Reason: ${REASON}`,
      userId: AHMED,
      userEmail: "ahmed@example.test",
      userRole: "ADMIN",
      userName: "Ahmed",
      companyId: C,
    });
  });

  it("the existing reads keep their shape and show the corrected start", async () => {
    await tick("2026-12-01", 7, 8);
    const periodsBefore = await readPmBuildingPeriods(h.db.direct, C, DAYAX);
    const historyBefore = await readUnitHistory(h.db.direct, { companyId: C, unitId: flat(7) });
    await move("2026-11-01");

    const periods = await readPmBuildingPeriods(h.db.direct, C, DAYAX);
    expect(periods).toEqual([{ ...periodsBefore[0], effectiveFrom: iso("2026-11-01") }]);
    // The shape gained the owner on 18 November 2026 (section 10.4: record them, show them). The
    // correction does not touch it: the owner on record is the same, from the same day, and the
    // comparison above proves it by holding every other key equal to what it was.
    expect(Object.keys(periods[0]).sort()).toEqual([
      "effectiveFrom",
      "effectiveTo",
      "id",
      "ownerFrom",
      "ownerIsCompanySelf",
      "ownerName",
      "ownerOrigin",
      "ownerPersonId",
      "unitCount",
      "unitIds",
    ]);
    expect(periods[0]).toMatchObject({ ownerPersonId: OWNER_PERSON, ownerName: "Hodan Yusuf", ownerFrom: iso("2026-12-01") });

    const history = await readUnitHistory(h.db.direct, { companyId: C, unitId: flat(7) });
    expect(Object.keys(history).sort()).toEqual(Object.keys(historyBefore).sort());
    expect(history.roles).toEqual([{ ...historyBefore.roles[0], effectiveFrom: iso("2026-11-01") }]);
    // Two entries are appended: the period's correction, then the role's own. Only the role's is read as a role date.
    expect(history.events).toHaveLength(historyBefore.events.length + 2);
    expect(history.events.slice(0, -2)).toEqual(historyBefore.events);
    expect(history.events[history.events.length - 2]).toMatchObject({
      type: "CORRECTION",
      module: "pm",
      sourceKind: "PM_BUILDING_ATTACHMENT",
      text: `Correction: this building's period in Property Management starts on 2026-11-01, not on 2026-12-01. This unit's own start moved with it. Reason: ${REASON}`,
    });
    const last = history.events[history.events.length - 1];
    expect(Object.keys(last).sort()).toEqual(Object.keys(historyBefore.events[0]).sort());
    expect(last).toMatchObject({ type: "CORRECTION", module: "pm", sourceKind: "PM_RENTAL_UNIT", text: `Correction: attached as rental unit from 2026-11-01, not from 2026-12-01. Reason: ${REASON}` });
  });

  it("the role fold reads a role correction as the period's start and leaves its end; other corrections are not roles", () => {
    const event = (type: string, sourceKind: string, facts: Record<string, unknown>) => ({ type, sourceKind, sourceRef: "r1", summary: { facts } });
    const attached = event("ROLE_ATTACHED", "PM_RENTAL_UNIT", { effectiveFrom: iso("2026-12-01"), effectiveTo: null });
    const detached = event("ROLE_DETACHED", "PM_RENTAL_UNIT", { effectiveFrom: iso("2026-12-01"), effectiveTo: iso("2026-12-20") });
    const corrected = event("CORRECTION", "PM_RENTAL_UNIT", { effectiveFrom: iso("2026-11-01"), effectiveTo: null });
    expect(rolesFromEvents([attached, corrected])).toEqual([{ roleKind: "PM_RENTAL_UNIT", module: "pm", ref: "r1", effectiveFrom: iso("2026-11-01"), effectiveTo: null }]);
    expect(rolesFromEvents([attached, detached, corrected])).toEqual([{ roleKind: "PM_RENTAL_UNIT", module: "pm", ref: "r1", effectiveFrom: iso("2026-11-01"), effectiveTo: iso("2026-12-20") }]);
    // A lease's or an ownership's CORRECTION is not a role and is ignored, as before.
    expect(rolesFromEvents([event("CORRECTION", "LEASE", { type: "CORRECTION", state: null })])).toEqual([]);
    // Nor is the building period's correction a date of the unit's role (ledger review F2).
    const ofPeriod = event("CORRECTION", "PM_BUILDING_ATTACHMENT", { type: "CORRECTION", buildingRole: "PM_BUILDING_ATTACHMENT", correction: { from: iso("2026-12-01"), to: iso("2026-11-01") } });
    expect(rolesFromEvents([attached, ofPeriod])).toEqual([{ roleKind: "PM_RENTAL_UNIT", module: "pm", ref: "r1", effectiveFrom: iso("2026-12-01"), effectiveTo: null }]);
  });

  it("ledger review F2: when no role moves, the period's old start is still recorded, in the transaction, on the unit of the period", async () => {
    // Flat 9 came into Property Management on its own on 5 October. The building is ticked from
    // 1 December naming only flat 9, which is already in: the tick makes no role.
    await h.db.runner.$transaction((tx) => attachRentalUnit(tx, { companyId: C, unitId: flat(9), effectiveFrom: D("2026-10-05") }));
    await tick("2026-12-01", 9);
    const rolesBefore = (await readUnitHistory(h.db.direct, { companyId: C, unitId: flat(9) })).roles;
    const attachmentId = period().id as string;

    const result = await move("2026-11-01");
    expect(result).toMatchObject({ direction: "EARLIER", moved: [], kept: [flat(9)], recordedOn: [flat(9)] });
    expect(startOf(period())).toBe(iso("2026-11-01"));
    expect(corrections()).toEqual([]);
    expect(periodCorrections()).toHaveLength(1);
    expect(periodCorrections()[0]).toMatchObject({ unitId: flat(9), type: "CORRECTION", sourceKind: "PM_BUILDING_ATTACHMENT", sourceRef: attachmentId });
    expect(periodCorrections()[0].summary).toMatchObject({
      text: `Correction: this building's period in Property Management starts on 2026-11-01, not on 2026-12-01. This unit's own dates are unchanged. Reason: ${REASON}`,
      facts: { correction: { of: "BUILDING_PERIOD", from: iso("2026-12-01"), to: iso("2026-11-01"), reason: REASON, unitRoleMoved: false, byUserId: AHMED, byUserName: "Ahmed" } },
    });
    // The unit's own role is exactly as it was, in the table and in its history.
    expect(startOf(role(9))).toBe(iso("2026-10-05"));
    expect((await readUnitHistory(h.db.direct, { companyId: C, unitId: flat(9) })).roles).toEqual(rolesBefore);
  });

  it("ledger review F2: a period none of whose units still holds a role is recorded on every unit of the building", async () => {
    await tick("2026-12-01", 7);
    await takeOut("2026-12-01", 7); // in and out on one date: the role holds no day
    const result = await move("2026-11-01");
    expect(result.moved).toEqual([]);
    expect(sorted(result.recordedOn)).toEqual(sorted(flats(7, 8, 9, 10)));
    expect(sorted(periodCorrections().map((e) => e.unitId as string))).toEqual(sorted(flats(7, 8, 9, 10)));
  });

  it("ledger review F2: the audit row is written in the transaction, so if it cannot be written the change is not made", async () => {
    await tick("2026-12-01", 7, 8);
    const before = written();
    h.db.failOn.add("auditLog");
    const failed = await call({ effectiveFrom: "2026-11-01", reason: REASON });
    expect(failed).toEqual({ status: 500, body: { success: false, error: "Failed to change the start date of the building's period in Property Management", code: "INTERNAL_ERROR" } });
    // Nothing was committed: not the period, not a role, not a Unit Event.
    expect(written()).toBe(before);
    expect(startOf(period())).toBe(iso("2026-12-01"));

    // So a retry is a real retry, not "already starts on that date".
    h.db.failOn.delete("auditLog");
    const retried = await call({ effectiveFrom: "2026-11-01", reason: REASON });
    expect(retried.status).toBe(200);
    expect(startOf(period())).toBe(iso("2026-11-01"));
    expect(all("auditLog")).toHaveLength(1);
  });
});

describe("brief 19: through the handler", () => {
  it("a manager is refused 403 and nothing is written", async () => {
    await tick("2026-12-01", 7);
    const before = written();
    const out = await call({ effectiveFrom: "2026-11-01", reason: REASON }, { manager: true });
    expect(out).toEqual({ status: 403, body: { success: false, error: "Only the company's administrator can change the start date of a period in Property Management.", code: "NOT_COMPANY_ADMIN" } });
    expect(written()).toBe(before);
    expect(all("auditLog")).toEqual([]);
  });

  it("a body with no reason, or a date that is not a day, answers 400 with the field's sentence", async () => {
    await tick("2026-12-01", 7);
    const before = written();
    expect(await call({ effectiveFrom: "2026-11-01" })).toEqual({ status: 400, body: { success: false, error: { reason: ["Give the reason for changing the start date"] }, code: "VALIDATION_FAILED" } });
    expect(await call({ effectiveFrom: "2026-11-01", reason: "   " })).toEqual({ status: 400, body: { success: false, error: { reason: ["Give the reason for changing the start date"] }, code: "VALIDATION_FAILED" } });
    expect(await call({ effectiveFrom: "2026-11-01", reason: "x".repeat(501) })).toEqual({ status: 400, body: { success: false, error: { reason: ["The reason must be 500 characters or fewer"] }, code: "VALIDATION_FAILED" } });
    expect(await call({ effectiveFrom: "2026-02-31", reason: REASON })).toEqual({ status: 400, body: { success: false, error: { effectiveFrom: ["The new start date must be a real date, as YYYY-MM-DD"] }, code: "VALIDATION_FAILED" } });
    expect(written()).toBe(before);
  });

  it("a later start with a lease in the way answers 409 with the code, the sentence and the documents, and writes no audit row", async () => {
    await tick("2026-11-01", 7);
    fake().seed("lease", { companyId: C, unitId: flat(7), startDate: D("2026-11-05"), endDate: null, rentAmount: 400, status: "ACTIVE", occupantType: "TENANT", isDeleted: false });
    const before = written();
    const out = await call({ effectiveFrom: "2026-11-10", reason: REASON });
    expect(out.status).toBe(409);
    expect(out.body).toMatchObject({
      success: false,
      code: "START_MOVE_STRANDS_DOCUMENTS",
      error:
        "The start date cannot be moved later, to 2026-11-10: a document already stands on days before it that would no longer be in Property Management: " +
        "the lease on Unit 7 from 2026-11-05. Cancel or reverse it first where that is possible, or choose a start date on or before 2026-11-05. Nothing was changed.",
      details: { count: 1, documents: [{ kind: "LEASE", unitNumber: "7" }] },
    });
    expect(written()).toBe(before);
    expect(all("auditLog")).toEqual([]);
  });

  it("a building that is not this company's, or an id that is not an id, is not found", async () => {
    expect(await call({ effectiveFrom: "2026-11-01", reason: REASON }, { buildingId: hex(0xb9) })).toEqual({ status: 404, body: { success: false, error: "Building not found", code: "BUILDING_NOT_FOUND" } });
    expect(await call({ effectiveFrom: "2026-11-01", reason: REASON }, { buildingId: "not-an-id" })).toEqual({ status: 404, body: { success: false, error: "Building not found", code: "BUILDING_NOT_FOUND" } });
  });

  it("a later start with nothing in the way is made, and the audit row says LATER", async () => {
    await tick("2026-11-01", 7, 8);
    const out = await call({ effectiveFrom: "2026-11-10", reason: REASON });
    expect(out.status).toBe(200);
    expect(out.body.data).toMatchObject({ direction: "LATER", moved: flats(7, 8), kept: [], warnings: [] });
    expect(startOf(period())).toBe(iso("2026-11-10"));
    expect(all("auditLog")).toMatchObject([{ action: "CORRECTION", metadata: { correction: true, direction: "LATER", from: iso("2026-11-01"), to: iso("2026-11-10") } }]);
    // Nothing was raised at the same moment: no alarm.
    expect(all("postingFailure")).toEqual([]);
    expect(sorted(all("unitLettingGuard").map((g) => `${g.id}:${g.version}`))).toEqual(sorted(flats(7, 8).map((id) => `${id}:1`)));
  });
});

describe("brief 19, ledger review F3: a charge raised at the same moment as a later start", () => {
  it("is found by the read after the commit: the Company's alarm is raised naming it, the answer carries a warning, and the change stands", async () => {
    await tick("2026-11-01", 7, 8);
    const EXPENSE = hex(0xe07);
    // Another writer commits an Expense charged to flat 7's owner, dated 3 November, while the change
    // is being made: the change's own check cannot see it, and nothing the two write is shared.
    h.afterCommit = () => {
      fake().seed("expense", { id: EXPENSE, companyId: C, title: "Plumbing", amount: 40, expenseDate: D("2026-11-03"), buildingId: DAYAX, unitId: flat(7), isOwnerChargeable: true });
      fake().seed("ownerLedgerTransaction", { companyId: C, ownerId: ZAHRA, unitId: flat(7), type: "OWNER_CHARGE", amount: 40, runningBalance: -40, referenceType: "EXPENSE", referenceId: EXPENSE, isDeleted: false });
    };

    const out = await call({ effectiveFrom: "2026-11-10", reason: REASON });
    const message =
      "The start date was changed, but a document was raised at the same moment on days that are no longer in Property Management: " +
      'the owner-charged expense "Plumbing" of 2026-11-03 (Unit 7). Cancel or reverse it.';
    expect(out.status).toBe(200);
    expect(out.body.success).toBe(true);
    expect(out.body.data).toMatchObject({
      direction: "LATER",
      moved: flats(7, 8),
      warnings: [{ code: "DOCUMENTS_STRANDED", message, count: 1, documents: [{ kind: "OWNER_CHARGED_EXPENSE", unitId: flat(7), unitNumber: "7", firstDay: iso("2026-11-03") }] }],
    });
    // The change stands, with its record.
    expect(startOf(period())).toBe(iso("2026-11-10"));
    expect(all("auditLog")).toHaveLength(1);
    // The durable alarm, in the Company's alarm table.
    expect(all("postingFailure")).toMatchObject([
      { companyId: C, operation: "PM_START_CHANGE_STRANDED_DOCUMENTS", sourceType: "PM_BUILDING_ATTACHMENT", sourceId: period().id, errorName: "DOCUMENTS_STRANDED", errorMessage: message },
    ]);
  });

  it("if the read after the commit fails, the answer is still 200, with a warning and an alarm that say so", async () => {
    await tick("2026-11-01", 7);
    h.afterCommit = () => {
      throw new Error("the database went away");
    };
    const out = await call({ effectiveFrom: "2026-11-10", reason: REASON });
    expect(out.status).toBe(200);
    expect(out.body.data).toMatchObject({
      direction: "LATER",
      warnings: [{ code: "STRANDING_RECHECK_FAILED", message: "The start date was changed, but the days it closed could not be read again for documents raised at the same moment. Check those days by hand." }],
    });
    expect(startOf(period())).toBe(iso("2026-11-10"));
    expect(all("postingFailure")).toMatchObject([{ operation: "PM_START_CHANGE_STRANDED_DOCUMENTS", errorName: "RECHECK_FAILED", sourceId: period().id }]);
  });

  it("an earlier start closes no day: nothing is read again and no alarm is raised", async () => {
    await tick("2026-12-01", 7);
    let ran = false;
    h.afterCommit = () => {
      ran = true;
    };
    const out = await call({ effectiveFrom: "2026-11-01", reason: REASON });
    expect(out.status).toBe(200);
    expect(out.body.data).toMatchObject({ direction: "EARLIER", warnings: [] });
    expect(ran).toBe(false);
    expect(all("postingFailure")).toEqual([]);
  });
});

describe("brief 19, ledger re-check R1: an Owner Invoice and a later start cannot both commit", () => {
  const guards = () => sorted(all("unitLettingGuard").map((g) => `${g.id}:${g.version}`));
  const NOT_OWED = "An owner is charged because a service was agreed, not because they own the unit. No invoice was created.";

  it("the run: a start moved later between the run's scope read and its transaction makes the run skip that owner, with the rule's own words, and nothing is written or posted", async () => {
    await tick("2026-11-01", 7, 8);
    // The run has read flats 7 and 8 as in Property Management on 1 November. Before its transaction
    // opens, the administrator's correction to 10 November commits.
    h.betweenCheckAndTransaction = () => move("2026-11-10");

    const out = await generateOwnerInvoices({ companyId: C, month: "2026-11", scope: null, createdById: null });
    expect(startOf(period())).toBe(iso("2026-11-10"));
    expect(out.created).toEqual([]);
    expect(out.skipped).toEqual([
      { ownerId: ZAHRA, ownerName: "Zahra Invented", reason: `Units 7 and 8 are not in Property Management for 2026-11, so no owner service charge is owed for them. ${NOT_OWED}` },
    ]);
    expect(all("ownerInvoice")).toEqual([]);
    expect(all("ownerInvoiceLine")).toEqual([]);
    expect(h.posted).toEqual([]);
  });

  it("the hand-made invoice has the same gap and the same answer: refused inside its transaction with the existing code and sentence", async () => {
    await tick("2026-11-01", 7, 8);
    h.betweenCheckAndTransaction = () => move("2026-11-10");
    const r = await refusal(createOwnerInvoice({ companyId: C, ownerId: ZAHRA, month: "2026-11", lines: [{ unitId: flat(7), rate: RATE }], createdById: null, scope: null }));
    expect(r).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", message: `Unit 7 is not in Property Management for 2026-11, so no owner service charge is owed for it. ${NOT_OWED}` });
    expect(all("ownerInvoice")).toEqual([]);
    expect(h.posted).toEqual([]);
  });

  it("the invoice claims the letting guard of each unit it bills in a building with a period, in its own transaction; committed first, it makes the later move refuse and name it", async () => {
    await tick("2026-11-01", 7, 8, 9);
    const out = await generateOwnerInvoices({ companyId: C, month: "2026-11", scope: null, createdById: null });
    expect(out.created.map((c) => c.ownerName)).toEqual(["Faarax Invented", "Zahra Invented"]);
    // One claim per unit billed, none for flat 10 (not billed).
    expect(guards()).toEqual(sorted(flats(7, 8, 9).map((id) => `${id}:1`)));
    const r = await refusal(move("2026-11-15"));
    expect(r.code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    expect(r.details).toMatchObject({ count: 3 });
  });

  it("THE CONTROL: a building with no period is billed by ownership as before, and no guard is made or claimed", async () => {
    // Dayax was never ticked: no period row and no role row anywhere, as every building was before.
    const out = await generateOwnerInvoices({ companyId: C, month: "2026-11", scope: null, createdById: null });
    expect(out.skipped).toEqual([]);
    expect(out.created).toMatchObject([{ ownerName: "Faarax Invented", totalAmount: 2 * RATE }, { ownerName: "Zahra Invented", totalAmount: 2 * RATE }]);
    expect(all("unitLettingGuard")).toEqual([]);
    expect(all("pmBuildingAttachment")).toEqual([]);
    expect(all("unitEvent")).toEqual([]);
  });
});

function fake() {
  return h.db;
}

/**
 * RULING A (the owner, 14 November 2026): "Keep the refusal and name the flat. Do not allow it by
 * shortening the flat's recorded time… **One thing to find out and tell me: can the user end the
 * building's period and tick again from the later date?** That leaves an honest gap rather than
 * rewriting anything, and it would be the correct door. If it works, say so in the refusal
 * sentence."
 *
 * This is the finding out. The door is walked here, step by step, through the real services.
 */
describe("ruling A: the door the refusal should name — end the period, then tick again later", () => {
  it("walks it: ticked 1 Oct, flat 8 taken out 20 Oct, the start cannot move to 1 Nov — but ending and re-ticking works", async () => {
    world();
    await tick("2026-10-01", 7, 8);
    await takeOut("2026-10-20", 8);

    // 1. The refusal ruling A keeps.
    const refused = await refusal(move("2026-11-01"));
    expect(refused).toMatchObject({ code: "START_MOVE_CLOSES_ENDED_ROLE" });

    // 2. End the building's period on the day the ended role's own time stops mattering.
    const ended = await h.db.runner.$transaction((tx) =>
      endPmBuilding(tx, { actor: PM_OWNER_ACTOR, companyId: C, buildingId: DAYAX, effectiveTo: D("2026-10-20"), byUserId: AHMED }),
    );
    expect(ended).toBeTruthy();
    expect(all("pmBuildingAttachment").every((p) => p.effectiveTo != null)).toBe(true);

    // 3. Tick again from the later date. Nothing was deleted or shortened: the old period and the
    //    old roles are still there, and the new period starts after them.
    await tick("2026-11-01", 7, 8);
    const periods = all("pmBuildingAttachment").map((p) => [startOf(p), p.effectiveTo ? (p.effectiveTo as Date).toISOString() : null]);
    expect(periods).toHaveLength(2);
    expect(periods[0][0]).toContain("2026-10-01");
    expect(periods[0][1]).toContain("2026-10-20");
    expect(periods[1][0]).toContain("2026-11-01");
    expect(periods[1][1]).toBeNull();
    // Flat 8's closed role from October is untouched, and it holds a new one from November.
    const eights = all("rentalUnit").filter((r) => r.unitId === flat(8));
    expect(eights).toHaveLength(2);
    expect(eights.some((r) => r.effectiveTo != null)).toBe(true);
    expect(eights.some((r) => r.effectiveTo == null)).toBe(true);
  });

  it("the door is shut while a letting is still open: ending is refused first, and that refusal says so", async () => {
    world();
    await tick("2026-10-01", 7, 8);
    h.db.seed("lease", { id: "lease-open", companyId: C, unitId: flat(7), isDeleted: false, isArchived: false, status: "ACTIVE", startDate: D("2026-10-05"), endDate: null, rentAmount: 300, securityDeposit: 0 });

    const refused = await refusal(
      h.db.runner.$transaction((tx) => endPmBuilding(tx, { actor: PM_OWNER_ACTOR, companyId: C, buildingId: DAYAX, effectiveTo: D("2026-10-20"), byUserId: AHMED })),
    );
    expect(refused.code).toBe("BUILDING_HAS_OPEN_LETTINGS");
  });
});
