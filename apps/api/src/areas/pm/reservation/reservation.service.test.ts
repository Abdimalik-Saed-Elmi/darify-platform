import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { getLedgerTotals } from "@/services/books/books.service";
import { HOLDING_DEPOSIT_ACCOUNTS } from "@/services/books/holding-deposit-accounts";
import { RecordNotInScope } from "@/areas/platform/access/access-refusal";
import { assertUnitNotHeldForOthers, createReservation, getReservation, listReservations, personIdsOfTenants, refundReservation, type PmDb } from "./reservation.service";
import { IllegalReservationTransition, ReservationRuleError, UnitHasHeldDeposit, UnitHeldByReservation } from "./reservation-rules";

/**
 * The PM Reservation service on the in-memory client (brief 14 D), by pattern of deal.service.test.ts:
 * the money is proven on the books (every entry balances, the deposit is a liability and never income),
 * the hold is proven against the Lease writers' check, and nothing moves by itself.
 */
const C = "c0000000000000000000000c";
const BUILDING = "b00000000000000000000001";
const UNIT = "a00000000000000000000001";
const UNIT2 = "a00000000000000000000002";
const P1 = "d00000000000000000000001";
const P2 = "d00000000000000000000002";
const T1 = "e10000000000000000000001";
const T2 = "e10000000000000000000002";
const BANK = "e00000000000000000000001";
const STAFF = "f00000000000000000000001";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T09:00:00Z`);
const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const now = day("2026-11-07");
const r2 = (n: number) => Math.round(n * 100) / 100;

function setup(options: { started?: boolean; timezone?: string } = {}) {
  const fake = new FakePrisma({ schema: true });
  fake.seed("company", { id: C, currency: "USD", name: "Hamar Homes", timezone: options.timezone ?? "Africa/Mogadishu" });
  if (options.started !== false) fake.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
  fake.seed("account", { id: BANK, companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  fake.seed("building", { id: BUILDING, companyId: C, name: "Waberi Heights", isDeleted: false });
  fake.seed("unit", { id: UNIT, companyId: C, buildingId: BUILDING, unitNumber: "305", floorNumber: 3, isDeleted: false });
  fake.seed("unit", { id: UNIT2, companyId: C, buildingId: null, unitNumber: "Plot 7", floorNumber: 0, isDeleted: false });
  fake.seed("person", { id: P1, companyId: C, name: "Ayaan Prospect", origin: "BACKFILL_TENANT", isDeleted: false });
  fake.seed("person", { id: P2, companyId: C, name: "Hodan Other", origin: "BACKFILL_TENANT", isDeleted: false });
  fake.seed("tenant", { id: T1, companyId: C, personId: P1, displayName: "Ayaan Prospect", isActive: true, isDeleted: false });
  fake.seed("tenant", { id: T2, companyId: C, personId: P2, displayName: "Hodan Other", isActive: true, isDeleted: false });
  const db = fake.asGlobalClient as unknown as PmDb;
  return { fake, db };
}
type Ctx = ReturnType<typeof setup>;

const by = { companyId: C, byUserId: STAFF, now };

function ledgerAccount(ctx: Ctx, customId: string) {
  return ctx.fake.all("ledgerAccount").find((a) => a.uniqueKey === `${C}:custom:${customId}`);
}
async function balance(ctx: Ctx, id: string | undefined, side: "debit" | "credit") {
  if (!id) return 0;
  const t = (await getLedgerTotals(ctx.fake.direct, C)).get(id);
  return t ? r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit) : 0;
}
const heldBalance = (ctx: Ctx) => balance(ctx, ledgerAccount(ctx, HOLDING_DEPOSIT_ACCOUNTS.HOLDING_DEPOSITS_HELD.customId)?.id as string, "credit");
const bankBalance = (ctx: Ctx) => ctx.fake.all("account").find((a) => a.id === BANK)!.balance as number;
const bankLedger = (ctx: Ctx) => balance(ctx, ctx.fake.all("ledgerAccount").find((a) => a.cashAndBankAccountId === BANK)?.id as string, "debit");

/** Every Journal Entry balances, and no holding-deposit entry ever touches an income account. */
function expectBooksSound(ctx: Ctx) {
  const lines = ctx.fake.all("journalLine");
  const byEntry = new Map<string, number>();
  for (const l of lines) byEntry.set(l.journalEntryId as string, r2((byEntry.get(l.journalEntryId as string) ?? 0) + (l.debit as number) - (l.credit as number)));
  for (const [entry, net] of byEntry) expect({ entry, net }).toEqual({ entry, net: 0 });
  const kinds = new Map(ctx.fake.all("ledgerAccount").map((a) => [a.id as string, a.kind as string]));
  const mine = new Set(ctx.fake.all("journalEntry").filter((e) => String(e.sourceType).startsWith("HOLDING_DEPOSIT")).map((e) => e.id as string));
  for (const l of lines.filter((l) => mine.has(l.journalEntryId as string))) expect(kinds.get(l.ledgerAccountId as string)).not.toBe("REVENUE");
}

/** The postings, as `sourceType: Dr account / Cr account amount`, for the ledger review. */
function postings(ctx: Ctx) {
  const cash = new Map(ctx.fake.all("account").map((a) => [a.id as string, a.name as string]));
  const names = new Map(ctx.fake.all("ledgerAccount").map((a) => [a.id as string, (a.cashAndBankAccountId ? cash.get(a.cashAndBankAccountId as string) : a.name) as string]));
  return ctx.fake
    .all("journalEntry")
    .filter((e) => String(e.sourceType).startsWith("HOLDING_DEPOSIT"))
    .map((e) => {
      const ls = ctx.fake.all("journalLine").filter((l) => l.journalEntryId === e.id);
      const side = (s: "debit" | "credit") => ls.filter((l) => (l[s] as number) > 0).map((l) => `${names.get(l.ledgerAccountId as string)} ${l[s]}`).join(" + ");
      return `${e.sourceType}: Dr ${side("debit")} / Cr ${side("credit")}`;
    });
}

const reserve = (ctx: Ctx, extra: Record<string, unknown> = {}) =>
  createReservation({ ...by, unitId: UNIT, personId: P1, holdUntil: "2026-11-30", depositMinor: 50_000, moneyAccountId: BANK, occurredAt: day("2026-11-07"), note: "Holding 305 for Ayaan", ...extra }, ctx.db);

describe("a reservation end to end", () => {
  it("is made with its deposit: Dr Cash & Bank / Cr Holding Deposits Held, a liability; then refunded, the reverse", async () => {
    const ctx = setup();
    const r = await reserve(ctx);
    expect(r).toMatchObject({ state: "HELD", unitId: UNIT, personId: P1, depositMinor: 50_000, currency: "USD", depositAccountId: BANK, depositOutcome: null, version: 0, holdLive: true, createdById: STAFF });
    expect(r.holdUntil.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(await heldBalance(ctx)).toBe(500);
    expect(bankBalance(ctx)).toBe(1500);
    expect(await bankLedger(ctx)).toBe(500);
    expectBooksSound(ctx);
    expect(ledgerAccount(ctx, HOLDING_DEPOSIT_ACCOUNTS.HOLDING_DEPOSITS_HELD.customId)).toMatchObject({ kind: "LIABILITY", code: "2070", name: "Holding Deposits Held", isBuiltIn: true });
    expect(ctx.fake.all("accountTransaction")).toEqual([expect.objectContaining({ accountId: BANK, type: "CREDIT", amount: 500, referenceType: "HOLDING_DEPOSIT", referenceId: r.id })]);

    const refunded = await refundReservation({ ...by, reservationId: r.id, now: day("2026-11-20"), occurredAt: day("2026-11-20"), note: "Ayaan changed her mind" }, ctx.db);
    expect(refunded).toMatchObject({ state: "REFUNDED", depositOutcome: "REFUNDED", depositSettledAccountId: BANK, version: 1, holdLive: false });
    expect(await heldBalance(ctx)).toBe(0);
    expect(bankBalance(ctx)).toBe(1000);
    expectBooksSound(ctx);
    expect(postings(ctx)).toEqual([
      "HOLDING_DEPOSIT_RECEIVED: Dr Salaam Bank 500 / Cr Holding Deposits Held 500",
      "HOLDING_DEPOSIT_REFUND: Dr Holding Deposits Held 500 / Cr Salaam Bank 500",
    ]);
    // the dimensions a PM report reads: the Unit and its Building, on every line
    for (const l of ctx.fake.all("journalLine")) expect(l).toMatchObject({ unitId: UNIT, buildingId: BUILDING });

    const view = await getReservation({ companyId: C, reservationId: r.id, now }, ctx.db);
    expect(view.events.map((e) => [e.kind, e.fromState, e.toState, e.occurredAt.toISOString().slice(0, 10), e.byUserId, e.note])).toEqual([
      ["TRANSITION", "HELD", "HELD", "2026-11-07", STAFF, "Holding 305 for Ayaan"],
      ["TRANSITION", "HELD", "REFUNDED", "2026-11-20", STAFF, "Ayaan changed her mind"],
    ]);
    expect(view.events[0].facts).toMatchObject({ effect: "RECEIVE", amountMinor: 50_000, accountId: BANK });
    expect(view.events[1].facts).toMatchObject({ effect: "REFUND", amountMinor: 50_000, accountId: BANK });
  });

  it("a refunded reservation can no longer change (409), and the deposit moved exactly once", async () => {
    const ctx = setup();
    const r = await reserve(ctx);
    await refundReservation({ ...by, reservationId: r.id }, ctx.db);
    await expect(refundReservation({ ...by, reservationId: r.id }, ctx.db)).rejects.toBeInstanceOf(IllegalReservationTransition);
    expect(ctx.fake.all("journalEntry")).toHaveLength(2);
  });

  it("two concurrent refunds of one reservation: one wins, the money moves once", async () => {
    const ctx = setup();
    const r = await reserve(ctx);
    const results = await Promise.allSettled([refundReservation({ ...by, reservationId: r.id }, ctx.db), refundReservation({ ...by, reservationId: r.id }, ctx.db)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(ctx.fake.all("reservationEvent")).toHaveLength(2);
    expect(await heldBalance(ctx)).toBe(0);
    expect(bankBalance(ctx)).toBe(1000);
  });

  it("a refund paid from a different Cash & Bank Account: that Account pays, and the journal's cash line is that Account's (ledger review, test 1)", async () => {
    const ctx = setup();
    const OTHER = "e00000000000000000000002";
    ctx.fake.seed("account", { id: OTHER, companyId: C, name: "Petty Cash", balance: 900, isDeleted: false, isActive: true });
    const r = await reserve(ctx);
    const refunded = await refundReservation({ ...by, reservationId: r.id, refundAccountId: OTHER }, ctx.db);
    expect(refunded).toMatchObject({ state: "REFUNDED", depositAccountId: BANK, depositSettledAccountId: OTHER });
    // the cash: the bank keeps the receipt, petty cash paid the refund
    expect(bankBalance(ctx)).toBe(1500);
    expect(ctx.fake.all("account").find((a) => a.id === OTHER)!.balance).toBe(400);
    expect(ctx.fake.all("accountTransaction").map((t) => [t.accountId, t.type, t.amount, t.referenceType])).toEqual([
      [BANK, "CREDIT", 500, "HOLDING_DEPOSIT"],
      [OTHER, "DEBIT", 500, "HOLDING_DEPOSIT_REFUND"],
    ]);
    // the books: the refund's cash line is petty cash's Ledger Account, not the bank's
    const refund = ctx.fake.all("journalEntry").find((e) => e.sourceType === "HOLDING_DEPOSIT_REFUND")!;
    const cashLine = ctx.fake.all("journalLine").find((l) => l.journalEntryId === refund.id && (l.credit as number) > 0)!;
    expect(ctx.fake.all("ledgerAccount").find((a) => a.id === cashLine.ledgerAccountId)).toMatchObject({ cashAndBankAccountId: OTHER });
    expect(await bankLedger(ctx)).toBe(500);
    expect(await heldBalance(ctx)).toBe(0);
    expectBooksSound(ctx);
  });

  it("a refund from a different Cash & Bank Account is refused when that Account cannot cover it", async () => {
    const ctx = setup();
    ctx.fake.seed("account", { id: "e00000000000000000000002", companyId: C, name: "Petty Cash", balance: 100, isDeleted: false, isActive: true });
    const r = await reserve(ctx);
    await expect(refundReservation({ ...by, reservationId: r.id, refundAccountId: "e00000000000000000000002" }, ctx.db)).rejects.toThrow(/insufficient|balance|cover/i);
    expect(await heldBalance(ctx)).toBe(500);
    const still = await getReservation({ companyId: C, reservationId: r.id, now }, ctx.db);
    expect(still.state).toBe("HELD");
  });
});

describe("what a reservation refuses", () => {
  it("every rule of the record: the person, the date, the deposit and the account", async () => {
    const ctx = setup();
    await expect(reserve(ctx, { personId: "nobody" })).rejects.toThrow("Choose the prospective tenant");
    await expect(reserve(ctx, { personId: "d0000000000000000000000f" })).rejects.toThrow("was not found");
    await expect(reserve(ctx, { holdUntil: undefined })).rejects.toThrow("Give the date the unit is held until");
    await expect(reserve(ctx, { holdUntil: "2026-11-06" })).rejects.toThrow("cannot be before today");
    await expect(reserve(ctx, { depositMinor: 0 })).rejects.toThrow("whole, positive amount");
    await expect(reserve(ctx, { moneyAccountId: undefined })).rejects.toThrow("Choose the Cash & Bank Account");
    await expect(reserve(ctx, { unitId: "a0000000000000000000000f" })).rejects.toThrow("Unit not found");
    expect(ctx.fake.all("reservation")).toHaveLength(0);
    expect(ctx.fake.all("journalEntry")).toHaveLength(0);
    expect(bankBalance(ctx)).toBe(1000);
  });

  it("a Unit carries one HELD reservation: a live hold refuses as a hold; a lapsed one frees the Unit for leases, but a new reservation waits until its deposit is refunded (ledger review F2)", async () => {
    const ctx = setup();
    const first = await reserve(ctx);
    await expect(reserve(ctx, { personId: P2 })).rejects.toBeInstanceOf(UnitHeldByReservation);
    await expect(reserve(ctx, { personId: P2 })).rejects.toThrow("reserved for someone else until 2026-11-30");
    // the day after the hold-until day: the first record is still HELD, but it no longer holds (R10-D3 (b))
    const later = day("2026-12-01");
    expect((await getReservation({ companyId: C, reservationId: first.id, now: later }, ctx.db))).toMatchObject({ state: "HELD", holdLive: false });
    await expect(assertUnitNotHeldForOthers(ctx.db, { companyId: C, unitId: UNIT, startDate: utc("2026-12-01"), personIds: [P2], now: later })).resolves.toBeUndefined();
    // its deposit is still held, and the native index allows one HELD record per Unit: the old deposit is refunded first
    const again = () => createReservation({ ...by, now: later, unitId: UNIT, personId: P2, holdUntil: "2026-12-15", depositMinor: 20_000, moneyAccountId: BANK }, ctx.db);
    await expect(again()).rejects.toBeInstanceOf(UnitHasHeldDeposit);
    await expect(again()).rejects.toThrow("earlier reservation (held until 2026-11-30) still holds its deposit; refund it before reserving the unit again");
    await refundReservation({ ...by, now: later, reservationId: first.id }, ctx.db);
    expect((await again()).state).toBe("HELD");
    expect(await heldBalance(ctx)).toBe(200);
    // nothing was refunded by itself
    expect(ctx.fake.all("journalEntry").map((e) => e.sourceType)).toEqual(["HOLDING_DEPOSIT_RECEIVED", "HOLDING_DEPOSIT_REFUND", "HOLDING_DEPOSIT_RECEIVED"]);
  });

  it("another Company reaches nothing: its reads answer not found, and its Units are not held by this Company's reservation", async () => {
    const ctx = setup();
    const C2 = "c0000000000000000000000d";
    ctx.fake.seed("company", { id: C2, currency: "USD", name: "Other Co", timezone: "Africa/Mogadishu" });
    const r = await reserve(ctx);
    await expect(getReservation({ companyId: C2, reservationId: r.id, now }, ctx.db)).rejects.toThrow("Reservation not found");
    await expect(refundReservation({ companyId: C2, byUserId: STAFF, now, reservationId: r.id }, ctx.db)).rejects.toThrow("Reservation not found");
    expect(await listReservations({ companyId: C2, now }, ctx.db)).toEqual([]);
    await expect(assertUnitNotHeldForOthers(ctx.db, { companyId: C2, unitId: UNIT, startDate: utc("2026-11-15"), personIds: [P2], now })).resolves.toBeUndefined();
    expect(ctx.fake.all("journalEntry")).toHaveLength(1);
    expect(ctx.fake.all("reservation")).toHaveLength(1);
  });

  it("the held account must be a liability: a wrong-kind account at its key refuses the deposit and nothing moves", async () => {
    const ctx = setup();
    ctx.fake.seed("ledgerAccount", { companyId: C, uniqueKey: `${C}:custom:pm-holding-deposits-held`, kind: "REVENUE", name: "Holding Deposits Held", code: "2070", isBuiltIn: true });
    await expect(reserve(ctx)).rejects.toThrow("must be a liability account");
    expect(ctx.fake.all("reservation")).toHaveLength(0);
    expect(ctx.fake.all("journalEntry")).toHaveLength(0);
    expect(bankBalance(ctx)).toBe(1000);
  });

  it("the deposit is refused before the Books Start Date, and no record is left behind", async () => {
    const ctx = setup();
    await expect(reserve(ctx, { occurredAt: day("2026-09-15"), now: day("2026-09-15"), holdUntil: "2026-09-30" })).rejects.toThrow(/Books Start Date|before/i);
    expect(ctx.fake.all("reservation")).toHaveLength(0);
    expect(ctx.fake.all("reservationEvent")).toHaveLength(0);
    expect(bankBalance(ctx)).toBe(1000);
  });

  it("layer 4: a caller scoped to other Buildings cannot make, see or refund a reservation on this Unit", async () => {
    const ctx = setup();
    const scope = { companyId: C, buildingIds: ["b00000000000000000000099"] };
    await expect(reserve(ctx, { scope })).rejects.toBeInstanceOf(RecordNotInScope);
    const r = await reserve(ctx);
    await expect(getReservation({ companyId: C, reservationId: r.id, scope }, ctx.db)).rejects.toBeInstanceOf(RecordNotInScope);
    await expect(refundReservation({ ...by, reservationId: r.id, scope }, ctx.db)).rejects.toBeInstanceOf(RecordNotInScope);
    expect(await listReservations({ companyId: C, scope, now }, ctx.db)).toEqual([]);
    expect(await listReservations({ companyId: C, scope: { companyId: C, buildingIds: [BUILDING] }, now }, ctx.db)).toHaveLength(1);
    // a plot (no Building) is outside every Building scope: it fails closed
    await expect(reserve(ctx, { unitId: UNIT2, scope: { companyId: C, buildingIds: [BUILDING] } })).rejects.toBeInstanceOf(RecordNotInScope);
    // a company-wide caller reaches it
    expect((await reserve(ctx, { unitId: UNIT2, scope: { companyId: C, buildingIds: null } })).state).toBe("HELD");
  });
});

describe("the list", () => {
  it("newest first, with whether each holds its Unit today, narrowed by unit, person, state or live", async () => {
    const ctx = setup();
    const a = await reserve(ctx, { holdUntil: "2026-11-10" });
    const b = await reserve(ctx, { unitId: UNIT2, personId: P2, holdUntil: "2026-12-31" });
    await refundReservation({ ...by, reservationId: a.id }, ctx.db);
    const c = await reserve(ctx, { holdUntil: "2026-11-08", now: day("2026-11-07") });
    const all = await listReservations({ companyId: C, now: day("2026-11-09") }, ctx.db);
    expect(all.map((r) => [r.id, r.state, r.holdLive])).toEqual([
      [c.id, "HELD", false],
      [b.id, "HELD", true],
      [a.id, "REFUNDED", false],
    ]);
    expect((await listReservations({ companyId: C, live: "true", now: day("2026-11-09") }, ctx.db)).map((r) => r.id)).toEqual([b.id]);
    expect((await listReservations({ companyId: C, live: false, now: day("2026-11-09") }, ctx.db)).map((r) => r.id)).toEqual([c.id, a.id]);
    expect((await listReservations({ companyId: C, unitId: UNIT2, now }, ctx.db)).map((r) => r.id)).toEqual([b.id]);
    expect((await listReservations({ companyId: C, personId: P1, state: "REFUNDED", now }, ctx.db)).map((r) => r.id)).toEqual([a.id]);
    expect(await listReservations({ companyId: C, state: "FORFEITED", now }, ctx.db)).toHaveLength(3); // an unknown state narrows nothing
  });
});

describe("the hold, as the Lease writers see it (R10-D2)", () => {
  it("refuses another person's lease on the held dates, allows the reserving person's, and allows a start after the hold", async () => {
    const ctx = setup();
    const r = await reserve(ctx);
    const check = (personIds: (string | null)[], startDate: Date, at = now) => assertUnitNotHeldForOthers(ctx.db, { companyId: C, unitId: UNIT, startDate, personIds, now: at });
    await expect(check([P2], utc("2026-11-15"))).rejects.toBeInstanceOf(UnitHeldByReservation);
    await expect(check([null], utc("2026-11-15"))).rejects.toThrow("reserved for someone else until 2026-11-30");
    await expect(check([P1], utc("2026-11-15"))).resolves.toBeUndefined();
    await expect(check([P2, P1], utc("2026-11-15"))).resolves.toBeUndefined();
    await expect(check([P2], utc("2026-12-01"))).resolves.toBeUndefined();
    await expect(check([P2], utc("2026-11-15"), day("2026-12-01"))).resolves.toBeUndefined();
    await expect(assertUnitNotHeldForOthers(ctx.db, { companyId: C, unitId: UNIT2, startDate: utc("2026-11-15"), personIds: [P2], now })).resolves.toBeUndefined();
    await refundReservation({ ...by, reservationId: r.id }, ctx.db);
    await expect(check([P2], utc("2026-11-15"))).resolves.toBeUndefined();
  });

  it("a hold is read against the Company's own calendar day: at 22:00Z on the hold-until day the Unit is already free in Mogadishu", async () => {
    const ctx = setup();
    await reserve(ctx, { holdUntil: "2026-11-30" });
    const late = new Date("2026-11-30T22:00:00Z");
    await expect(assertUnitNotHeldForOthers(ctx.db, { companyId: C, unitId: UNIT, startDate: utc("2026-11-15"), personIds: [P2], now: late })).resolves.toBeUndefined();
    const utcCompany = setup({ timezone: "UTC" });
    await reserve(utcCompany, { holdUntil: "2026-11-30" });
    await expect(assertUnitNotHeldForOthers(utcCompany.db, { companyId: C, unitId: UNIT, startDate: utc("2026-11-15"), personIds: [P2], now: late })).rejects.toBeInstanceOf(UnitHeldByReservation);
  });

  it("the Lease's parties are its Tenants' Persons; a Tenant with no Person is someone else", async () => {
    const ctx = setup();
    ctx.fake.seed("tenant", { id: "e10000000000000000000003", companyId: C, personId: null, displayName: "No Person Yet", isActive: true, isDeleted: false });
    expect(await personIdsOfTenants(ctx.db, C, [T1, T2, T1])).toEqual(expect.arrayContaining([P1, P2]));
    expect(await personIdsOfTenants(ctx.db, C, ["e10000000000000000000003"])).toEqual([null]);
    expect(await personIdsOfTenants(ctx.db, C, [])).toEqual([]);
  });

  it("a rule error is a 400 and a 409 is a 409, as the controller maps them", () => {
    expect(new ReservationRuleError("x").statusCode).toBe(400);
    expect(new IllegalReservationTransition("REFUNDED", "HELD").statusCode).toBe(409);
  });
});
