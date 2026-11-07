import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { BSON, MongoClient, type Db as MongoDb } from "mongodb";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { openOwnership } from "@/areas/core/ownership.service";
import { ensureOwnerPerson, createPerson } from "@/areas/core/person.service";
import { handOverUnit, HandoverRefused, type HandoverInput } from "@/areas/core/unit-handover";
import { readUnitHistory } from "@/areas/core/unit-history.service";
import { ownersForPeriod } from "@/areas/core/ownership-period";
import { attachInventoryItem } from "@/areas/sales/inventory-item.service";
import { attachRentalUnit } from "@/areas/pm/rental-unit.service";
import { changeMembership } from "@/areas/assoc/association.service";
import { fixPaymentSplit } from "@/services/financial/payment-split.service";
import { recordPaymentInBooks } from "@/services/books/rent-postings.service";
import { syncUnitOccupancy } from "@/services/unit-occupancy.service";
import { getOwnerBalance, postOwnerRentCollection } from "@/services/owner-ledger.service";
import { UNIT_HANDOVER_PORTS } from "@/routes/admin/unit/UnitHandover.Routes";

/**
 * Brief 8 section I: the unit handover against a REAL local mongod (synthetic data only), through the
 * same ports the HTTP route wires (UNIT_HANDOVER_PORTS) and inside a real transaction.
 * Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1 (the switch the other
 * *.mongo.test.ts files use), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27148/?replicaSet=rs0&directConnection=true npx vitest run src/areas/core/unit-handover.mongo.test.ts
 * It uses its own database (b8i_handover_test), dropped before each case.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b8i_handover_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const NOW = day("2025-07-15");
/** Payment ids, as pm's collection code stores them (ObjectIds); P_MARCH sorts first. */
const P_MARCH = "0000000000000000000a0301";
const P_APRIL = "0000000000000000000a0401";
type Tx = Prisma.TransactionClient;

describe.skipIf(!local)("unit handover on a real mongod (brief 8 section I)", () => {
  let mc: MongoClient;
  let raw: MongoDb;
  let db: PrismaClient;

  // The machine runs ten sections' mongods at once: generous timeouts, and no database drop per test.
  vi.setConfig({ testTimeout: 300_000, hookTimeout: 300_000 });
  const COLLECTIONS = [
    "Company", "User", "Unit", "Ownership", "Tenant", "Lease", "LeaseTenant", "Invoice", "OwnerLedgerTransaction", "UnitFeeSettings",
    "OwnerInvoice", "OwnerInvoiceLine", "RentSchedule", "FinancialPayment", "core_persons", "core_unit_events", "pm_rental_units",
    "sales_inventory_items", "sales_deals", "assoc_associations", "assoc_units", "assoc_quotas",
  ];

  beforeAll(async () => {
    mc = new MongoClient(URL!);
    await mc.connect();
    raw = mc.db(DB);
    await raw.dropDatabase();
    // Transactions cannot create a collection on every server version: create them up front.
    for (const c of COLLECTIONS) await raw.createCollection(c);
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
  });
  afterAll(async () => {
    await db?.$disconnect();
    await raw?.dropDatabase();
    await mc?.close();
  });
  beforeEach(async () => {
    for (const c of COLLECTIONS) await raw.collection(c).deleteMany({});
  });

  // ------------------------------------------------------------------ fixtures
  async function company() {
    const c = await db.company.create({
      data: { name: "Handover Co", businessType: "PROPERTY_MANAGEMENT", phone: "000", email: `co-${new BSON.ObjectId().toHexString()}@example.test`, country: "SO", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu" } as Prisma.CompanyUncheckedCreateInput,
      select: { id: true },
    });
    return c.id;
  }
  async function ownerLogin(companyId: string, name: string) {
    const u = await db.user.create({
      data: { email: `${name.toLowerCase()}-${new BSON.ObjectId().toHexString()}@example.test`, password: "x", name, role: "PROPERTY_OWNER", companyId },
      select: { id: true },
    });
    const personId = await ensureOwnerPerson(db as unknown as Tx, u.id);
    return { userId: u.id, personId: personId! };
  }
  async function unit(companyId: string, propertyId?: string) {
    const u = await db.unit.create({
      data: { unitNumber: "403", floorNumber: 4, companyId, ...(propertyId ? { propertyId } : {}) } as Prisma.UnitUncheckedCreateInput,
      select: { id: true },
    });
    return u.id;
  }
  /** A let Unit: Tenant, ACTIVE Lease for 2025, monthly rent 500. */
  async function lease(companyId: string, unitId: string) {
    const t = await db.tenant.create({ data: { companyId, displayName: "Hodan Ali", isActive: true }, select: { id: true } });
    const l = await db.lease.create({
      data: { companyId, unitId, startDate: day("2025-01-01"), endDate: day("2025-12-31"), rentAmount: 500, status: "ACTIVE", occupantType: "TENANT" },
      select: { id: true },
    });
    await db.leaseTenant.create({ data: { leaseId: l.id, tenantId: t.id } });
    return { tenantId: t.id, leaseId: l.id };
  }
  let invoiceSeq = 0;
  async function invoice(companyId: string, unitId: string, x: { tenantId: string; leaseId: string }, month: string, balance: number, storedStart?: Date) {
    invoiceSeq += 1;
    const start = storedStart ?? day(`${month}-01`);
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
    return db.invoice.create({
      data: {
        companyId, unitId, tenantId: x.tenantId, leaseId: x.leaseId, invoiceNumber: `INV-25-${String(invoiceSeq).padStart(6, "0")}`,
        totalAmount: 500, rentAmount: 500, paidAmount: 500 - balance, balance, status: balance > 0 ? "PENDING" : "PAID",
        dueDate: start, periodStartDate: start, periodEndDate: storedStart ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 2, -1, 21)) : end,
      },
      select: { id: true, periodStartDate: true, periodEndDate: true },
    });
  }
  /** Section F's own attach: the sales role, and its ROLE_ATTACHED event. */
  const list = (companyId: string, unitId: string, from: string) => attachInventoryItem(db as unknown as Tx, { companyId, unitId, effectiveFrom: day(from) });
  /** Section F's own attach of the pm role. */
  const inPm = (companyId: string, unitId: string, from: string) => attachRentalUnit(db as unknown as Tx, { companyId, unitId, effectiveFrom: day(from) });
  /** What G's pipeline leaves when a sale closes. */
  async function closedDeal(companyId: string, unitId: string, buyerPersonId: string) {
    const d = await db.deal.create({ data: { companyId, unitId, buyerPersonId, state: "CLOSED" }, select: { id: true } });
    return d.id;
  }
  const handover = (input: HandoverInput) => db.$transaction((tx) => handOverUnit(tx, UNIT_HANDOVER_PORTS, { now: NOW, ...input }), { maxWait: 10_000, timeout: 30_000 });

  /** Every document of every collection, canonical Extended JSON, by _id. */
  async function snapshot(): Promise<Record<string, string[]>> {
    const out: Record<string, string[]> = {};
    for (const c of (await raw.listCollections().toArray()).map((x) => x.name).sort()) {
      out[c] = (await raw.collection(c).find({}).sort({ _id: 1 }).toArray()).map((d) => BSON.EJSON.stringify(d, { relaxed: false }));
    }
    return out;
  }
  const ids = (s: Record<string, string[]>) => Object.fromEntries(Object.entries(s).map(([c, docs]) => [c, docs.map((d) => (JSON.parse(d) as { _id: { $oid: string } })._id.$oid)]));
  /** Nothing deleted: every _id before is still there after. */
  function expectNothingDeleted(before: Record<string, string[]>, after: Record<string, string[]>) {
    const a = ids(after);
    for (const [c, list] of Object.entries(ids(before))) for (const id of list) expect(a[c], `${c} lost ${id}`).toContain(id);
  }
  const LEASE_SIDE = ["Lease", "LeaseTenant", "Tenant", "Invoice", "RentSchedule", "FinancialPayment"];

  // --------------------------------------------------------------------- tests
  it("sales -> PM on a let Unit: the lease survives byte for byte, the buyer inherits it, unit_id is unchanged, nothing is deleted", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Abdirahman");
    const buyer = await ownerLogin(C, "Khadija");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    await inPm(C, U, "2024-06-01");
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx); // settle the caches, as every Lease writer does
    await invoice(C, U, L, "2025-01", 0);
    await invoice(C, U, L, "2025-02", 0);
    await invoice(C, U, L, "2025-03", 0);
    await list(C, U, "2025-02-01"); // let AND for sale: both roles at once (brief section F)
    const deal = await closedDeal(C, U, buyer.personId);

    const before = await snapshot();
    const result = await handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01") });
    const after = await snapshot();

    // The tenant notices nothing: every lease-side row is byte-identical.
    for (const c of LEASE_SIDE) expect(after[c] ?? [], c).toEqual(before[c] ?? []);
    // unit_id never changes: the Unit row is the same row, byte for byte (its Occupancy cache included).
    expect(after.Unit).toEqual(before.Unit);
    expectNothingDeleted(before, after);

    expect(result.detached).toMatchObject({ module: "sales", roleKind: "SALES_INVENTORY_ITEM", outcome: "DETACHED" });
    expect(result.attached).toMatchObject({ module: "pm", roleKind: "PM_RENTAL_UNIT", outcome: "CONTINUED" });
    expect(result.listeners.pm).toMatchObject({ occupancy: "RENTED", mandateImplemented: false, mandate: { periodApportionment: "WHOLE_PERIOD" } });

    const items = await db.salesInventoryItem.findMany({ where: { unitId: U } });
    expect(items.map((i) => i.effectiveTo?.toISOString())).toEqual(["2025-04-01T00:00:00.000Z"]);
    const owns = await db.ownership.findMany({ where: { unitId: U }, select: { ownerId: true, personId: true, ownerShare: true, startDate: true, endDate: true, isActive: true, occupancyType: true, isDeleted: true }, orderBy: { startDate: "asc" } });
    expect(owns).toEqual([
      { ownerId: seller.userId, personId: seller.personId, ownerShare: 10000, startDate: day("2024-01-01"), endDate: day("2025-04-01"), isActive: false, occupancyType: "RENTAL", isDeleted: false },
      // The new Owner inherits the let Unit: its Occupancy cache is filled from the same Lease.
      { ownerId: buyer.userId, personId: buyer.personId, ownerShare: 10000, startDate: day("2025-04-01"), endDate: null, isActive: true, occupancyType: "RENTAL", isDeleted: false },
    ]);

    // Each step is a Unit Event, labelled with the Module that wrote it, and carries the handover.
    const events = await db.unitEvent.findMany({ where: { unitId: U }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    const handoverEvents = events.filter((e) => (e.summary as { context?: unknown }).context);
    expect(handoverEvents.map((e) => [e.module, e.type])).toEqual([
      ["sales", "ROLE_DETACHED"],
      ["core", "OWNERSHIP_ENDED"],
      ["core", "OWNERSHIP_BEGAN"],
    ]);
    for (const e of handoverEvents) expect((e.summary as { context: unknown }).context).toEqual({ handover: { saleRef: deal, from: "sales", to: "pm", transferDate: "2025-04-01T00:00:00.000Z" } });
    expect(events.some((e) => e.sourceKind === "LEASE" && e.createdAt > handoverEvents[0].createdAt)).toBe(false); // the lease got no event
  });

  it("the owner statement: rent before the transfer date is the seller's, rent after it the buyer's (ADR-046 M6-Q1), with today's collection code", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Nimco");
    const buyer = await ownerLogin(C, "Fadumo");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    await list(C, U, "2025-02-01");

    await invoice(C, U, L, "2025-01", 0);
    await invoice(C, U, L, "2025-02", 0);
    // March is collected before the handover, by pm's real collection code: credited to the seller.
    const march = await invoice(C, U, L, "2025-03", 0);
    await db.$transaction((tx) => postOwnerRentCollection(tx, { companyId: C, unitId: U, rentAmount: 500, referenceType: "PAYMENT", referenceId: P_MARCH }));

    const deal = await closedDeal(C, U, buyer.personId);
    await handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01") });

    // After the handover the invoice run issues April, and it is collected: credited to the buyer.
    const april = await invoice(C, U, L, "2025-04", 0);
    await db.$transaction((tx) => postOwnerRentCollection(tx, { companyId: C, unitId: U, rentAmount: 500, referenceType: "PAYMENT", referenceId: P_APRIL }));

    const credits = await db.ownerLedgerTransaction.findMany({ where: { unitId: U, type: "RENT_INCOME" }, select: { ownerId: true, referenceId: true, amount: true }, orderBy: { referenceId: "asc" } });
    expect(credits).toEqual([
      { ownerId: seller.userId, referenceId: P_MARCH, amount: 500 },
      { ownerId: buyer.userId, referenceId: P_APRIL, amount: 500 },
    ]);
    expect(await getOwnerBalance(seller.userId, C, db as unknown as Tx)).toBe(500);
    expect(await getOwnerBalance(buyer.userId, C, db as unknown as Tx)).toBe(500);

    // Core's rule (section B's ownersForPeriod, ADR-046) agrees on both periods, from core Ownership alone.
    const spans = await db.ownership.findMany({ where: { unitId: U }, select: { id: true, personId: true, ownerShare: true, startDate: true, endDate: true, isActive: true, isDeleted: true } });
    const who = (p: { periodStartDate: Date; periodEndDate: Date }, mode: "WHOLE_PERIOD" | "PRO_RATA" = "WHOLE_PERIOD") =>
      ownersForPeriod(spans, { start: p.periodStartDate, end: p.periodEndDate }, mode).owners.map((o) => [o.personId, o.days]);
    expect(who(march)).toEqual([[seller.personId, 31]]);
    expect(who(april)).toEqual([[buyer.personId, 30]]);
    // A period straddling the date: WHOLE_PERIOD gives it to the first day's Owner; PRO_RATA splits by days.
    const straddle = { periodStartDate: day("2025-03-16"), periodEndDate: day("2025-04-15") };
    expect(who(straddle)).toEqual([[seller.personId, 31]]);
    expect(who(straddle, "PRO_RATA").sort()).toEqual([[buyer.personId, 15], [seller.personId, 16]].sort());
    expect(ownersForPeriod(spans, { start: straddle.periodStartDate, end: straddle.periodEndDate }, "PRO_RATA").issues).toEqual([]);
  });

  it("refuses, and writes nothing, while rent from before the transfer is unpaid (today's code would credit it to the buyer)", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Asha");
    const buyer = await ownerLogin(C, "Omar");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    await invoice(C, U, L, "2025-03", 120); // part-paid March
    await list(C, U, "2025-02-01");
    const deal = await closedDeal(C, U, buyer.personId);
    const before = await snapshot();
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01") })).rejects.toMatchObject({ code: "RENT_OPEN_BEFORE_TRANSFER" });
    expect(await snapshot()).toEqual(before);
  });

  it("refuses a back-dated transfer over Invoices already issued for later periods (ADR-046 M6-Q2), and a future one", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Ilhan");
    const buyer = await ownerLogin(C, "Yusuf");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    for (const m of ["2025-01", "2025-02", "2025-03", "2025-04"]) await invoice(C, U, L, m, 0);
    await list(C, U, "2025-02-01");
    const deal = await closedDeal(C, U, buyer.personId);
    const before = await snapshot();
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01") })).rejects.toMatchObject({ code: "BACKDATED_TRANSFER_NEEDS_CORRECTION" });
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-08-01") })).rejects.toMatchObject({ code: "FUTURE_TRANSFER" });
    expect(await snapshot()).toEqual(before);
  });

  it("a buyer with no owner login cannot be given an Ownership yet (Ownership.ownerId is a required User), and nothing is written", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Hawa");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    await list(C, U, "2025-02-01");
    const buyerPersonId = await createPerson(db as unknown as Tx, { companyId: C, origin: "RECORDED", identity: { name: "Buyer without login" } });
    const deal = await closedDeal(C, U, buyerPersonId);
    const before = await snapshot();
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "assoc", target: {}, transferDate: day("2025-04-01") })).rejects.toBeInstanceOf(HandoverRefused);
    const assoc = await db.association.create({ data: { companyId: C, name: "Block A" }, select: { id: true } });
    const b2 = await snapshot();
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "assoc", target: { associationId: assoc.id, quotas: [{ unitId: U, basisPoints: 10000 }] }, transferDate: day("2025-04-01") })).rejects.toMatchObject({ code: "BUYER_HAS_NO_OWNER_LOGIN" });
    expect(await snapshot()).toEqual(b2);
    expect(b2.Ownership).toEqual(before.Ownership);
  });

  it("refuses a sale that is not closed, a second handover of the same sale, and joint buyers into PM", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Sahra");
    const b1 = await ownerLogin(C, "Ali");
    const b2 = await ownerLogin(C, "Muna");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    await list(C, U, "2025-02-01");
    const open = await db.deal.create({ data: { companyId: C, unitId: U, buyerPersonId: b1.personId, state: "RESERVATION" }, select: { id: true } });
    await expect(handover({ companyId: C, unitId: U, saleRef: open.id, to: "pm", transferDate: day("2025-04-01") })).rejects.toMatchObject({ code: "SALE_NOT_CLOSED" });
    const deal = await closedDeal(C, U, b1.personId);
    const joint = [{ personId: b1.personId, ownerShare: 5000 }, { personId: b2.personId, ownerShare: 5000 }];
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01"), buyers: joint })).rejects.toMatchObject({ code: "JOINT_OWNERSHIP_NOT_IN_PM" });
    await handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01") });
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01") })).rejects.toMatchObject({ code: "NOT_IN_SALES" });
  });

  it("one Unit through all three lines: let, sold into PM, listed again, sold into an association; the whole role history in one read", async () => {
    const C = await company();
    const a = await ownerLogin(C, "Abdi");
    const b = await ownerLogin(C, "Bashir");
    const c = await ownerLogin(C, "Caasha");
    const d = await ownerLogin(C, "Deeqa");
    const propertyId = new BSON.ObjectId().toHexString();
    const U = await unit(C, propertyId);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: a.userId, startDate: day("2024-01-01") });
    await inPm(C, U, "2024-06-01");
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    for (const m of ["2025-01", "2025-02", "2025-03"]) await invoice(C, U, L, m, 0);
    const leaseBefore = (await snapshot()).Lease;

    await list(C, U, "2025-02-01");
    const sale1 = await closedDeal(C, U, b.personId);
    await handover({ companyId: C, unitId: U, saleRef: sale1, to: "pm", transferDate: day("2025-04-01") });

    // The invoice run bills April and May under the buyer, and they are paid, before the next sale.
    for (const m of ["2025-04", "2025-05"]) await invoice(C, U, L, m, 0);
    await list(C, U, "2025-05-01");
    const assoc = await db.association.create({ data: { companyId: C, name: "Hodan Towers Owners", propertyId }, select: { id: true } });
    const sale2 = await closedDeal(C, U, c.personId);
    const before2 = await snapshot();
    const r2 = await handover({
      companyId: C, unitId: U, saleRef: sale2, to: "assoc", target: { associationId: assoc.id, quotas: [{ unitId: U, basisPoints: 10000 }] }, transferDate: day("2025-06-01"),
    });
    const after2 = await snapshot();
    expect(r2.attached).toMatchObject({ module: "assoc", roleKind: "ASSOC_UNIT", outcome: "ATTACHED" });
    // Section B's writer kept its rule: the one Unit holds the whole schedule.
    expect(await db.participationQuota.findMany({ where: { unitId: U }, select: { basisPoints: true, effectiveTo: true } })).toEqual([{ basisPoints: 10000, effectiveTo: null }]);
    expectNothingDeleted(before2, after2);
    expect(after2.Lease).toEqual(leaseBefore); // still the same Lease, untouched across two sales
    expect(L.leaseId).toBeTruthy();

    const h = await readUnitHistory(db as unknown as Tx, { companyId: C, unitId: U });
    expect(h.unitId).toBe(U);
    const iso = (s: string) => s.slice(0, 10);
    expect(h.roles.map((r) => [r.module, r.roleKind, iso(r.effectiveFrom), r.effectiveTo && iso(r.effectiveTo)])).toEqual([
      ["pm", "PM_RENTAL_UNIT", "2024-06-01", null],
      ["sales", "SALES_INVENTORY_ITEM", "2025-02-01", "2025-04-01"],
      ["sales", "SALES_INVENTORY_ITEM", "2025-05-01", "2025-06-01"],
      ["assoc", "ASSOC_UNIT", "2025-06-01", null],
    ]);
    expect(h.ownerships.map((o) => [o.personId, o.ownerShare, iso(o.startDate), o.endDate && iso(o.endDate), o.isActive])).toEqual([
      [a.personId, 10000, "2024-01-01", "2025-04-01", false],
      [b.personId, 10000, "2025-04-01", "2025-06-01", false],
      [c.personId, 10000, "2025-06-01", null, true],
    ]);
    expect(h.ownerships.map((o) => o.name)).toEqual(["Abdi", "Bashir", "Caasha"]);
    expect(d.personId).toBeTruthy();
    expect(h.leases.map((l) => [l.leaseId, iso(l.startDate)])).toEqual([[L.leaseId, "2025-01-01"]]);
    // The timeline names every line that ever held the Unit, and the two handovers.
    expect([...new Set(h.events.map((e) => e.module))].sort()).toEqual(["assoc", "core", "pm", "sales"]);
    expect(h.events.filter((e) => e.handover).map((e) => [e.handover!.saleRef, e.module, e.type])).toEqual([
      [sale1, "sales", "ROLE_DETACHED"],
      [sale1, "core", "OWNERSHIP_ENDED"],
      [sale1, "core", "OWNERSHIP_BEGAN"],
      [sale2, "sales", "ROLE_DETACHED"],
      [sale2, "core", "OWNERSHIP_ENDED"],
      [sale2, "core", "OWNERSHIP_BEGAN"],
      [sale2, "assoc", "ROLE_ATTACHED"],
    ]);
    // The role periods read from core events equal the Modules' own role rows (the read touches no module table).
    const rows = [
      ...(await db.rentalUnit.findMany({ where: { unitId: U } })).map((r) => ({ module: "pm", ref: r.id, effectiveFrom: r.effectiveFrom.toISOString(), effectiveTo: r.effectiveTo?.toISOString() ?? null })),
      ...(await db.salesInventoryItem.findMany({ where: { unitId: U } })).map((r) => ({ module: "sales", ref: r.id, effectiveFrom: r.effectiveFrom.toISOString(), effectiveTo: r.effectiveTo?.toISOString() ?? null })),
      ...(await db.assocUnit.findMany({ where: { unitId: U } })).map((r) => ({ module: "assoc", ref: r.id, effectiveFrom: r.effectiveFrom.toISOString(), effectiveTo: r.effectiveTo?.toISOString() ?? null })),
    ].sort((x, y) => x.ref.localeCompare(y.ref));
    expect(h.roles.map((r) => ({ module: r.module, ref: r.ref, effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo })).sort((x, y) => x.ref.localeCompare(y.ref))).toEqual(rows);
  });

  it("sales -> assoc for a flat already in the association: the membership continues and only the Owner changes", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Layla");
    const buyer = await ownerLogin(C, "Mahad");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const assoc = await db.association.create({ data: { companyId: C, name: "Block B" }, select: { id: true } });
    await changeMembership(db as unknown as Tx, { companyId: C, associationId: assoc.id, effectiveFrom: day("2024-01-01"), attach: [U], quotas: [{ unitId: U, basisPoints: 10000 }] });
    const member = (await db.assocUnit.findFirstOrThrow({ where: { unitId: U }, select: { id: true } }));
    await list(C, U, "2025-03-01");
    const deal = await closedDeal(C, U, buyer.personId);
    const joint = await ownerLogin(C, "Nuur");
    const r = await handover({
      companyId: C, unitId: U, saleRef: deal, to: "assoc", target: { associationId: assoc.id }, transferDate: day("2025-04-01"),
      buyers: [{ personId: buyer.personId, ownerShare: 6667 }, { personId: joint.personId, ownerShare: 3333 }],
    });
    expect(r.attached).toEqual({ module: "assoc", roleKind: "ASSOC_UNIT", ref: member.id, outcome: "CONTINUED" });
    expect(r.ownership.began.map((o) => o.ownerShare)).toEqual([6667, 3333]);
    const other = await db.association.create({ data: { companyId: C, name: "Block C" }, select: { id: true } });
    await list(C, U, "2025-05-01");
    const deal2 = await closedDeal(C, U, seller.personId);
    void deal2;
    await expect(handover({ companyId: C, unitId: U, saleRef: deal2, to: "assoc", target: { associationId: other.id }, transferDate: day("2025-06-01"), buyers: [{ personId: seller.personId, ownerShare: 10000 }] })).rejects.toMatchObject({ code: "UNIT_IN_ANOTHER_ASSOCIATION" });
  });

  // ---------------------------------------------- reopened after the ledger review (LEDGER-REVIEW-I.md)
  it("D1: refuses while rent before the transfer was never invoiced (an Invoice raised later would be posted to the buyer)", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Ayan");
    const buyer = await ownerLogin(C, "Bile");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    await invoice(C, U, L, "2025-01", 0);
    await invoice(C, U, L, "2025-02", 0); // March: never invoiced
    await list(C, U, "2025-02-01");
    const deal = await closedDeal(C, U, buyer.personId);
    const before = await snapshot();
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01") })).rejects.toMatchObject({
      code: "RENT_UNBILLED_BEFORE_TRANSFER",
      details: { unbilled: [{ leaseId: L.leaseId, fromDay: "2025-03-01", toDay: "2025-03-31", days: 31 }] },
    });
    expect(await snapshot()).toEqual(before);
  });

  it("D2: re-splitting the seller's pre-transfer Payment after the handover is refused; the seller keeps the rent", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Cawo");
    const buyer = await ownerLogin(C, "Dahir");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    await invoice(C, U, L, "2025-01", 0);
    await invoice(C, U, L, "2025-02", 0);
    const march = await invoice(C, U, L, "2025-03", 0);
    const pay = await db.financialPayment.create({
      data: { companyId: C, unitId: U, invoiceId: march.id, leaseId: L.leaseId, tenantId: L.tenantId, accountId: "0000000000000000000ac001", paymentMethodId: "0000000000000000000ac002", amount: 500, allocatedRent: 500, receiptNumber: "RCP-2025-00001", paymentMonth: "2025-03", paidAt: day("2025-03-10"), status: "PAID" } as Prisma.FinancialPaymentUncheckedCreateInput,
      select: { id: true },
    });
    await db.$transaction((tx) => postOwnerRentCollection(tx, { companyId: C, unitId: U, rentAmount: 500, referenceType: "PAYMENT", referenceId: pay.id }));
    await list(C, U, "2025-02-01");
    await handover({ companyId: C, unitId: U, saleRef: await closedDeal(C, U, buyer.personId), to: "pm", transferDate: day("2025-04-01") });

    await expect(db.$transaction((tx) => fixPaymentSplit(tx, { companyId: C, paymentId: pay.id, split: { RENT: 500 } }), { timeout: 30_000 })).rejects.toThrow(/before the Unit was sold/);
    expect(await getOwnerBalance(seller.userId, C, db as unknown as Tx)).toBe(500);
    expect(await getOwnerBalance(buyer.userId, C, db as unknown as Tx)).toBe(0);
    expect(await db.ownerLedgerTransaction.findMany({ where: { referenceId: pay.id, type: "RENT_INCOME" }, select: { ownerId: true, isDeleted: true } })).toEqual([{ ownerId: seller.userId, isDeleted: false }]);
  });

  it("D5: joint buyers cannot reach a Unit pm still manages through the assoc target", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Faadumo");
    const j1 = await ownerLogin(C, "Geedi");
    const j2 = await ownerLogin(C, "Hibo");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    await inPm(C, U, "2024-06-01");
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    for (const m of ["2025-01", "2025-02", "2025-03"]) await invoice(C, U, L, m, 0);
    await list(C, U, "2025-02-01");
    const assoc = await db.association.create({ data: { companyId: C, name: "Block D" }, select: { id: true } });
    const deal = await closedDeal(C, U, j1.personId);
    const before = await snapshot();
    await expect(handover({
      companyId: C, unitId: U, saleRef: deal, to: "assoc", target: { associationId: assoc.id, quotas: [{ unitId: U, basisPoints: 10000 }] }, transferDate: day("2025-04-01"),
      buyers: [{ personId: j1.personId, ownerShare: 5000 }, { personId: j2.personId, ownerShare: 5000 }],
    })).rejects.toMatchObject({ code: "JOINT_OWNERSHIP_WHILE_IN_PM" });
    expect(await snapshot()).toEqual(before);
  });

  it("D6: an April Invoice stored at Mogadishu midnight (21:00Z on 31 March) counts as April: a 1 April transfer is back-dated", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Istahil");
    const buyer = await ownerLogin(C, "Jaamac");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    for (const m of ["2025-01", "2025-02", "2025-03"]) await invoice(C, U, L, m, 0);
    await invoice(C, U, L, "2025-04", 0, new Date("2025-03-31T21:00:00.000Z"));
    await list(C, U, "2025-02-01");
    const deal = await closedDeal(C, U, buyer.personId);
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01") })).rejects.toMatchObject({ code: "BACKDATED_TRANSFER_NEEDS_CORRECTION" });
  });

  it("D3: a rent Payment with no Invoice for a month before the handover is refused (it would be credited to the buyer)", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Kaafi");
    const buyer = await ownerLogin(C, "Luul");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    for (const m of ["2025-01", "2025-02", "2025-03"]) await invoice(C, U, L, m, 0);
    await list(C, U, "2025-02-01");
    await handover({ companyId: C, unitId: U, saleRef: await closedDeal(C, U, buyer.personId), to: "pm", transferDate: day("2025-04-01") });
    const pay = (paymentMonth: string, receiptNumber: string) =>
      db.financialPayment.create({
        data: { companyId: C, unitId: U, leaseId: L.leaseId, tenantId: L.tenantId, accountId: "0000000000000000000ac001", paymentMethodId: "0000000000000000000ac002", amount: 500, allocatedRent: 500, receiptNumber, paymentMonth, paidAt: day("2025-04-20"), status: "PAID" } as Prisma.FinancialPaymentUncheckedCreateInput,
        select: { id: true, amount: true, accountId: true, paidAt: true, receiptNumber: true, invoiceId: true, unitId: true },
      });
    const rent = { RENT: 500, DEPOSIT: 0, WATER: 0, ELECTRICITY: 0, WASTE: 0 } as Parameters<typeof recordPaymentInBooks>[1]["allocation"];
    const march = await pay("2025-03", "RCP-2025-00031");
    await expect(db.$transaction((tx) => recordPaymentInBooks(tx, { companyId: C, payment: march, allocation: rent }), { timeout: 30_000 })).rejects.toThrow(/before the Unit was sold/);
    expect(await getOwnerBalance(buyer.userId, C, db as unknown as Tx)).toBe(0);
  });

  it("D4: an owner-occupied Unit (the seller's own OWNER Lease running) is refused until that Lease ends", async () => {
    const C = await company();
    const seller = await ownerLogin(C, "Maryan");
    const buyer = await ownerLogin(C, "Naasir");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const t = await db.tenant.create({ data: { companyId: C, displayName: "Maryan", isActive: true }, select: { id: true } });
    const l = await db.lease.create({ data: { companyId: C, unitId: U, startDate: day("2024-01-01"), rentAmount: 0, status: "ACTIVE", occupantType: "OWNER" }, select: { id: true } });
    await db.leaseTenant.create({ data: { leaseId: l.id, tenantId: t.id } });
    await syncUnitOccupancy(U, db as unknown as Tx);
    await list(C, U, "2025-02-01");
    const deal = await closedDeal(C, U, buyer.personId);
    const before = await snapshot();
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "pm", transferDate: day("2025-04-01") })).rejects.toMatchObject({ code: "OWNER_OCCUPIED_LEASE_OPEN" });
    expect(await snapshot()).toEqual(before);
  });
});
