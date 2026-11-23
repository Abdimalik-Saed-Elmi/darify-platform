import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { BSON, MongoClient, type Db as MongoDb } from "mongodb";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { openOwnership } from "@/areas/core/ownership.service";
import { ensureOwnerPerson, createPerson, ensureCompanySelfPerson } from "@/areas/core/person.service";
import { handOverUnit, HandoverRefused, type HandoverInput } from "@/areas/core/unit-handover";
import { readUnitHistory } from "@/areas/core/unit-history.service";
import { ownersForPeriod } from "@/areas/core/ownership-period";
import { attachInventoryItem } from "@/areas/sales/inventory-item.service";
import { attachRentalUnit } from "@/areas/pm/rental-unit.service";
import { changeMembership } from "@/areas/assoc/association.service";
import { fixPaymentSplit } from "@/services/financial/payment-split.service";
import { recordPaymentInBooks } from "@/services/financial/rent-postings.service";
import { syncUnitOccupancy } from "@/services/unit-occupancy.service";
import { getOwnerBalance, postOwnerRentCollection } from "@/services/owner-ledger.service";
import { UNIT_HANDOVER_PORTS } from "@/routes/admin/unit/UnitHandover.Routes";
import { runBooksCatchUp } from "@/services/books/books-catch-up.service";
import { syncInvoiceBooks } from "@/services/financial/rent-postings.service";
import { syncExpenseOwnerCharge } from "@/services/owner-charge.service";
import { repostSupplierUtilities } from "@/services/financial/supplier-utility-repost.service";
import { initiateInvoiceWaafiPayment } from "@/services/financial/waafi-invoice-payment.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// As src/index.ts does (P2-1 slice 1): the catch-up (D7) and the supplier-utility re-post (N4) read the modules through the books' ports.
registerBooksModulePorts();


// Brief 9 B1, ledger re-review N3: the WaafiPay initiation reads the app's Prisma client and calls
// the provider. Here the client is this file's own (the test mongod), and the provider is a stub that
// counts its calls and answers by throwing: the N3 test proves it is never reached for a pre-handover
// Invoice. Nothing in this file's import graph touches the app client at import time.
const waafi = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown>, providerCalls: 0 }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, {
    get: (_t, prop) => {
      const v = waafi.db[prop];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(waafi.db) : v;
    },
  }),
}));
vi.mock("@/services/waafipay.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay.service")>()),
  getCompanyWaafiPayCredentials: async () => ({ merchantUid: "M", apiUserId: "U", apiKey: "K", environment: "SANDBOX" }),
  initiatePurchase: async () => {
    waafi.providerCalls += 1;
    throw new Error("provider reached");
  },
}));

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
    // Brief 9 B1: the books catch-up and the Owner Charge cases write these.
    "JournalEntry", "JournalLine", "LedgerAccount", "BooksSettings", "PostingFailure", "AccountTransaction", "Account", "Expense", "ExpenseCategory",
    // Brief 9 B1, N3 and N4.
    "UtilityCompany", "UtilityCharge", "WaafiPayTransaction", "company_waafipay_settings",
  ];

  beforeAll(async () => {
    mc = new MongoClient(URL!);
    await mc.connect();
    raw = mc.db(DB);
    await raw.dropDatabase();
    // Transactions cannot create a collection on every server version: create them up front.
    for (const c of COLLECTIONS) await raw.createCollection(c);
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
    waafi.db = db as unknown as Record<string | symbol, unknown>;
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
  async function company(timezone = "Africa/Mogadishu") {
    const c = await db.company.create({
      data: { name: "Handover Co", phone: "000", email: `co-${new BSON.ObjectId().toHexString()}@example.test`, country: "SO", city: "Mogadishu", currency: "USD", timezone } as Prisma.CompanyUncheckedCreateInput,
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
    const d = await db.deal.create({ data: dealData(companyId, unitId, buyerPersonId, "CLOSED"), select: { id: true } });
    return d.id;
  }
  /** G's Deal now requires its Listing, price, currency and transition date (Brief 9 B1: the fixture had drifted). */
  const dealData = (companyId: string, unitId: string, buyerPersonId: string, state: "CLOSED" | "RESERVATION") => ({
    companyId, unitId, buyerPersonId, state, listingId: new BSON.ObjectId().toHexString(), offerPriceMinor: 10_000_000, currency: "USD", stateChangedAt: day("2025-03-01"),
  });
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
    expect(result.listeners.pm).toMatchObject({ occupancy: "OCCUPIED", mandateImplemented: false, mandate: { periodApportionment: "WHOLE_PERIOD" } });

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
    for (const e of handoverEvents) {
      expect((e.summary as { context: unknown }).context).toEqual({
        handover: { saleRef: deal, from: "sales", to: "pm", transferDate: "2025-04-01T00:00:00.000Z" },
        // Brief 9 B1 (R6-LR-I-1): the tenancy disclosure (no deposit was ever paid on this Lease).
        disclosure: { tenancy: { subjectToTenancy: true, depositHeld: false, leaseEndsOn: "2025-12-31T00:00:00.000Z" }, disclosedTo: { sellers: [seller.personId], buyers: [buyer.personId] } },
      });
    }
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

  it("R9-32c (Brief 14 G8): \"today\" is this Company's own day, read from Company.timezone through the platform port, not Mogadishu's and not UTC's", async () => {
    // The date check runs before the sale is looked up, so with a sale reference that exists nowhere
    // the next refusal, SALE_NOT_FOUND, is the proof that the date was accepted.
    const utc = (iso: string) => new Date(iso);
    const nowhere = () => new BSON.ObjectId().toHexString();
    // Tokyo (UTC+9): 16:00Z on 14 July is 01:00 on 15 July in Tokyo, 19:00 on 14 July in Mogadishu, and 14 July in UTC.
    // Dated 15 July: today in Tokyo. Without the port (Mogadishu fallback) or with the UTC day it would be refused.
    const tokyo = await company("Asia/Tokyo");
    await expect(handover({ companyId: tokyo, unitId: nowhere(), saleRef: nowhere(), to: "pm", transferDate: day("2025-07-15"), now: utc("2025-07-14T16:00:00Z") })).rejects.toMatchObject({ code: "SALE_NOT_FOUND" });
    // New York (UTC-4 in July): 02:00Z on 15 July is 22:00 on 14 July there, though 05:00 on 15 July in Mogadishu and 15 July in UTC.
    // Dated 15 July: tomorrow in New York, refused. Without the port it would be accepted, and the buyer credited a day early.
    const newYork = await company("America/New_York");
    await expect(handover({ companyId: newYork, unitId: nowhere(), saleRef: nowhere(), to: "pm", transferDate: day("2025-07-15"), now: utc("2025-07-15T02:00:00Z") })).rejects.toMatchObject({ code: "FUTURE_TRANSFER" });
    // A zone that is not an IANA name is refused with its own code (ledger review F3), never guessed.
    const badZone = await company("Mogadishu Time");
    await expect(handover({ companyId: badZone, unitId: nowhere(), saleRef: nowhere(), to: "pm", transferDate: day("2025-07-14"), now: utc("2025-07-14T16:00:00Z") })).rejects.toMatchObject({ code: "COMPANY_TIMEZONE_INVALID" });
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
    const open = await db.deal.create({ data: dealData(C, U, b1.personId, "RESERVATION"), select: { id: true } });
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
      // Brief 9 B1 (D8): a joint set records its designated holder and the parts its shares come from.
      residualShareHolder: buyer.personId,
      buyers: [{ personId: buyer.personId, parts: 2, ownerShare: 6667 }, { personId: joint.personId, parts: 1, ownerShare: 3333 }],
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

  // The D4 test stood here ("an owner-occupied Unit ... is refused until that Lease ends": the code
  // OWNER_OCCUPIED_LEASE_OPEN, and nothing written). It was DELETED, not loosened: it proved a refusal
  // for a kind of Lease that one occupancy path withdrew (the owner, 23 November 2026, 17:00
  // section 1), and the guard it tested is gone from areas/pm/unit-handover.ts with it.
  //
  // WHAT REPLACED IT, AND IT WENT IN A DAY LATE. The ruling withdrew the KIND of lease; the harm it
  // prevented was a FIGURE. RENT_FREE_LEASE_INHERITED is the figure's refusal, and it shipped with no
  // test at all - in the same change set arguing that "a hand-run is not a gate". A second reviewer
  // found two defects in its status filter, and both are of a kind one case here would have caught,
  // which is the whole argument for this block existing. Each case below was RED against the first
  // version of that filter, except where it says otherwise.

  /** A zero-rent lease on the Unit, at whatever status and dates the case needs. */
  async function zeroRentLease(
    companyId: string,
    unitId: string,
    opts: { status?: string; startDate?: Date; endDate?: Date | null; moveOutDate?: Date | null; terminatedAt?: Date | null; rentAmount?: number } = {},
  ) {
    const t = await db.tenant.create({ data: { companyId, displayName: "Caasha Nuur", isActive: true }, select: { id: true } });
    const l = await db.lease.create({
      data: {
        companyId,
        unitId,
        startDate: opts.startDate ?? day("2025-01-01"),
        endDate: opts.endDate === undefined ? day("2025-12-31") : opts.endDate,
        moveOutDate: opts.moveOutDate ?? null,
        terminatedAt: opts.terminatedAt ?? null,
        rentAmount: opts.rentAmount ?? 0,
        status: (opts.status ?? "ACTIVE") as never,
        occupantType: "TENANT",
      } as Prisma.LeaseUncheckedCreateInput,
      select: { id: true },
    });
    await db.leaseTenant.create({ data: { leaseId: l.id, tenantId: t.id } });
    return { tenantId: t.id, leaseId: l.id };
  }

  /** A seller, a buyer, a Unit owned since 2024, and a closed deal. No lease, no invoices. */
  async function unitForSale(names: [string, string]) {
    const C = await company();
    const seller = await ownerLogin(C, names[0]);
    const buyer = await ownerLogin(C, names[1]);
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    await list(C, U, "2025-02-01");
    const deal = await closedDeal(C, U, buyer.personId);
    return { C, U, deal };
  }

  const sellOn = (x: { C: string; U: string; deal: string }, iso: string) =>
    handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day(iso) });

  it("refuses the handover of a Unit whose buyer would inherit a lease at zero rent", async () => {
    const x = await unitForSale(["Nasra", "Guled"]);
    await zeroRentLease(x.C, x.U);
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    const before = await snapshot();
    await expect(sellOn(x, "2025-04-01")).rejects.toMatchObject({ code: "RENT_FREE_LEASE_INHERITED" });
    expect(await snapshot()).toEqual(before);
  });

  it("PLANTED, the harm the first filter missed: a PENDING zero-rent lease is the schema default", async () => {
    // `status LeaseStatus @default(PENDING)` - the shape every lease has until somebody activates it.
    // The first filter read `notIn: ["PENDING","CANCELLED"]`, so a seller could write himself a
    // zero-rent lease starting next month, leave it pending, sell, and the lease activated under the
    // buyer with no blocker fired. GREEN against the old guard this replaced, which read
    // `status: { in: ["ACTIVE","PENDING"] }`; RED against my first version of the new one.
    const x = await unitForSale(["Sahra", "Bashiir"]);
    await zeroRentLease(x.C, x.U, { status: "PENDING", startDate: day("2025-05-01"), endDate: day("2026-04-30") });
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    await expect(sellOn(x, "2025-04-01")).rejects.toMatchObject({ code: "RENT_FREE_LEASE_INHERITED" });
  });

  it("PLANTED: a zero-rent lease TERMINATED before the transfer is over, and the sale proceeds", async () => {
    // Terminating sets `terminatedAt` and LEAVES `endDate` alone. The first filter neither selected
    // `terminatedAt` nor excluded a future `endDate`, so this legitimate sale was refused and the
    // operator was told to "end the lease" that had already ended - escapable only by falsifying a
    // historical record. This case is the whole reason the filter now asks the dates, not the status.
    const x = await unitForSale(["Hodan", "Diiriye"]);
    await zeroRentLease(x.C, x.U, { status: "TERMINATED", endDate: day("2027-12-31"), terminatedAt: day("2025-02-28") });
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    await expect(sellOn(x, "2025-04-01")).resolves.toBeTruthy();
  });

  it("a zero-rent lease whose contract ended before the transfer does not block it", async () => {
    const x = await unitForSale(["Faadumo", "Maxamed"]);
    await zeroRentLease(x.C, x.U, { startDate: day("2024-01-01"), endDate: day("2025-01-31"), status: "EXPIRED" });
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    await expect(sellOn(x, "2025-04-01")).resolves.toBeTruthy();
  });

  it("a lease at a real rent transfers silently, as it always has: the test is the figure", async () => {
    const x = await unitForSale(["Ubax", "Cawil"]);
    const L = await zeroRentLease(x.C, x.U, { rentAmount: 500 });
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    // Billed and settled to the transfer date. Without this the sale is refused for an unrelated and
    // correct reason - RENT_UNBILLED_BEFORE_TRANSFER - which is what the first run of this case hit,
    // and a test that passes or fails for the wrong refusal proves nothing about this one.
    for (const m of ["2025-01", "2025-02", "2025-03"]) await invoice(x.C, x.U, L, m, 0);
    await expect(sellOn(x, "2025-04-01")).resolves.toBeTruthy();
  });

  it("PLANTED: the unanswerable refusal comes FIRST, so it cannot hide behind this one", async () => {
    // It sat fourth of five while its own comment said "LAST of the refusals on purpose". With both
    // faults present the operator was told to re-price the lease, did so, retried, and only then met
    // BACKDATED_TRANSFER_NEEDS_CORRECTION - the one refusal with no remedy built. RED before the move.
    const x = await unitForSale(["Shamso", "Khadar"]);
    const L = await zeroRentLease(x.C, x.U);
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    await invoice(x.C, x.U, L, "2025-04", 0); // issued for a period from the transfer date onward
    await expect(sellOn(x, "2025-04-01")).rejects.toMatchObject({ code: "BACKDATED_TRANSFER_NEEDS_CORRECTION" });
  });

  /*
   * THE THREE CASES REVIEW 3 FOUND, AND THEY ARE BOTH DIRECTIONS OF THE SAME MISTAKE. My corrected
   * filter made two status exceptions: it honoured the one status no code enforces and omitted the
   * two that do mean over. Every case here was RED against that version.
   */

  it("PLANTED: RENEWED is EXTENDED AND STILL RUNNING, so the lease is still inherited", async () => {
    /*
     * I had excluded RENEWED as "superseded by the lease that renewed it". There is no successor
     * lease in this system. `unit-history-rules.ts`: "a lease that is not terminated has its contract
     * end moved later, or made open-ended (a renewal or an extension). **Only the end moves.**" And
     * nothing in src/ ever writes RENEWED - the only writer is the operator, through the status
     * dropdown on the lease screen.
     *
     * So the refusal could be evaded with ONE FIELD and no record falsified: set Status to Renewed,
     * sell, set it back to Active. The buyer then holds a running zero-rent lease and pays the
     * management charge on it. That is the PENDING fault again - a status word excluded on an
     * assumption about what it means - which is why the filter now asks the dates and names only the
     * statuses that genuinely say "never ran" or "over".
     */
    const x = await unitForSale(["Ifrah", "Warsame"]);
    await zeroRentLease(x.C, x.U, { status: "RENEWED", endDate: day("2026-12-31") });
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    await expect(sellOn(x, "2025-04-01")).rejects.toMatchObject({ code: "RENT_FREE_LEASE_INHERITED" });
  });

  it("PLANTED: EXPIRED with NO closing date lets the sale through - the ruling's own central case", async () => {
    /*
     * `expireLease` writes `status: EXPIRED` and NO date, and an open-ended lease has no `endDate` to
     * close it. So the case this whole ruling exists for - an owner living in his own unit at zero
     * rent, open-ended, who moves out and whose lease is marked Expired - was refused, with the
     * remedy "end or re-price the lease" already done and no date to transfer after. The only ways
     * past were to back-date an end (falsifying when it ended) or to call it CANCELLED (claiming it
     * never ran). That is review 2's harm restored under a different status word: I fixed it for
     * `terminatedAt` and left it open for EXPIRED.
     */
    const x = await unitForSale(["Deeqa", "Siyaad"]);
    await zeroRentLease(x.C, x.U, { status: "EXPIRED", endDate: null });
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    await expect(sellOn(x, "2025-04-01")).resolves.toBeTruthy();
  });

  it("PLANTED: a tenant who has MOVED OUT has stopped, whatever the contract end still says", async () => {
    // pm's own rule for a lease's last day is `moveOutDate ?? endDate` (leaseLastDay, R10-R1(a)), and
    // my filter ignored `moveOutDate` entirely - so a zero-rent lease whose tenant left in February,
    // with a contract still reading 2027, blocked an April sale.
    const x = await unitForSale(["Barwaaqo", "Jaamac"]);
    await zeroRentLease(x.C, x.U, { endDate: day("2027-12-31"), moveOutDate: day("2025-02-28") });
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    await expect(sellOn(x, "2025-04-01")).resolves.toBeTruthy();
  });

  it("THE CONTROL on the other side: a RUNNING zero-rent lease with no dates at all still refuses", async () => {
    // Open-ended, ACTIVE, no end, no move-out, no termination. Nothing says it has stopped, so the
    // buyer carries it. If the date test alone decided, this would be the case it got right and the
    // two above the ones it got wrong - both halves are needed.
    const x = await unitForSale(["Qamar", "Liibaan"]);
    await zeroRentLease(x.C, x.U, { endDate: null });
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    await expect(sellOn(x, "2025-04-01")).rejects.toMatchObject({ code: "RENT_FREE_LEASE_INHERITED" });
  });

  it("CANCELLED never ran, so it does not block the sale", async () => {
    const x = await unitForSale(["Sagal", "Cumar"]);
    await zeroRentLease(x.C, x.U, { status: "CANCELLED", endDate: null });
    await syncUnitOccupancy(x.U, db as unknown as Tx);
    await expect(sellOn(x, "2025-04-01")).resolves.toBeTruthy();
  });
  // ------------------------------------------------- brief 9 section B1 (D7, D1's standing check, D8, R6-LR-I-1)
  /** A let Unit sold on 1 April 2025, with January to March billed and paid under the seller. */
  async function soldLetUnit(names: [string, string]) {
    const C = await company();
    const seller = await ownerLogin(C, names[0]);
    const buyer = await ownerLogin(C, names[1]);
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const L = await lease(C, U);
    await syncUnitOccupancy(U, db as unknown as Tx);
    const inv = [];
    for (const m of ["2025-01", "2025-02", "2025-03"]) inv.push(await invoice(C, U, L, m, 0));
    await list(C, U, "2025-02-01");
    const deal = await closedDeal(C, U, buyer.personId);
    return { C, seller, buyer, U, L, inv, deal };
  }
  const booksFrom = (companyId: string, iso: string) =>
    db.booksSettings.upsert({ where: { companyId }, create: { companyId, booksStartDate: day(iso) }, update: { booksStartDate: day(iso) } });
  /** Owner ids on an Invoice's active Journal Entry (its Uncollected Owner Rent side). */
  async function invoiceEntryOwners(companyId: string, invoiceId: string) {
    // reversedAt / reversalOfId are never written on an active entry, so filter here (where: { x: null } misses unset fields).
    const e = (await db.journalEntry.findMany({ where: { companyId, sourceType: "INVOICE", sourceId: invoiceId }, select: { id: true, reversedAt: true, reversalOfId: true } })).find((r) => !r.reversedAt && !r.reversalOfId);
    if (!e) return null;
    const lines = await db.journalLine.findMany({ where: { journalEntryId: e.id }, select: { ownerId: true } });
    return [...new Set(lines.map((l) => l.ownerId).filter((v): v is string => !!v))];
  }
  type PayData = { invoiceId?: string; receiptNumber: string; paymentMonth: string; paidAt: string; allocatedRent?: number; allocatedDeposit?: number; amount?: number };
  const rentPayment = (x: { C: string; U: string; L: { leaseId: string; tenantId: string } }, data: PayData) =>
    db.financialPayment.create({
      data: {
        companyId: x.C, unitId: x.U, leaseId: x.L.leaseId, tenantId: x.L.tenantId, accountId: "0000000000000000000ac001", paymentMethodId: "0000000000000000000ac002",
        amount: data.amount ?? 500, allocatedRent: data.allocatedRent ?? 500, allocatedDeposit: data.allocatedDeposit ?? 0, receiptNumber: data.receiptNumber,
        paymentMonth: data.paymentMonth, paidAt: day(data.paidAt), status: "PAID", ...(data.invoiceId ? { invoiceId: data.invoiceId } : {}),
      } as Prisma.FinancialPaymentUncheckedCreateInput,
      select: { id: true, amount: true, accountId: true, paidAt: true, receiptNumber: true, invoiceId: true, unitId: true },
    });
  const RENT_ONLY = (n: number) => ({ RENT: n, SECURITY_DEPOSIT: 0, WATER: 0, ELECTRICITY: 0, WASTE: 0 }) as unknown as Parameters<typeof recordPaymentInBooks>[1]["allocation"];
  const LONG = { maxWait: 10_000, timeout: 60_000 };

  it("B9 D7 (guard): refuses while a pre-transfer Invoice has no active Journal Entry after the Books Start Date", async () => {
    const x = await soldLetUnit(["Qamar", "Rooble"]);
    await booksFrom(x.C, "2025-01-01"); // books on; the three Invoices never posted (a PostingFailure, or saved before the start was set)
    const before = await snapshot();
    await expect(handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") })).rejects.toMatchObject({
      code: "RENT_NOT_POSTED_BEFORE_TRANSFER",
      details: { invoices: [{ periodStart: "2025-01-01" }, { periodStart: "2025-02-01" }, { periodStart: "2025-03-01" }] },
    });
    expect(await snapshot()).toEqual(before);
  });

  it("B9 D7 (catch-up): an Invoice paid under the seller but never posted is healed onto the SELLER's 2110 after the handover, not the buyer's", async () => {
    const x = await soldLetUnit(["Sagal", "Tahliil"]);
    const march = x.inv[2];
    const pay = await rentPayment(x, { invoiceId: march.id, receiptNumber: "RCP-2025-00301", paymentMonth: "2025-03", paidAt: "2025-03-10" });
    await db.$transaction((tx) => postOwnerRentCollection(tx, { companyId: x.C, unitId: x.U, rentAmount: 500, referenceType: "FINANCIAL_PAYMENT", referenceId: pay.id }));
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") }); // books not on yet
    await booksFrom(x.C, "2025-01-01"); // switched on later, dated in the past: the catch-up posts what is waiting
    await runBooksCatchUp(x.C, { db: db as unknown as Tx, run: (work) => db.$transaction(work, LONG) });
    expect(await invoiceEntryOwners(x.C, march.id)).toEqual([x.seller.userId]);
  });

  it("B9 D1 standing check: an Invoice raised AFTER the handover for a pre-handover period posts to the seller, and a Payment on it is refused", async () => {
    const x = await soldLetUnit(["Ubah", "Warsame"]);
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") });
    await booksFrom(x.C, "2025-01-01");
    // A path the handover guard cannot see: a March Invoice raised later (a back-dated Lease change, a manual Invoice).
    const late = await invoice(x.C, x.U, x.L, "2025-03", 500);
    await db.$transaction((tx) => syncInvoiceBooks(tx, { companyId: x.C, invoiceId: late.id }), LONG);
    expect(await invoiceEntryOwners(x.C, late.id)).toEqual([x.seller.userId]);
    const pay = await rentPayment(x, { invoiceId: late.id, receiptNumber: "RCP-2025-00302", paymentMonth: "2025-03", paidAt: "2025-04-20" });
    await expect(db.$transaction((tx) => recordPaymentInBooks(tx, { companyId: x.C, payment: pay, allocation: RENT_ONLY(500) }), LONG)).rejects.toThrow(/before the Unit was sold/);
    expect(await getOwnerBalance(x.buyer.userId, x.C, db as unknown as Tx)).toBe(0);
  });

  it("B9 D7 (re-split): a pre-transfer Payment with NO Owner Ledger row cannot be re-split onto the buyer after the handover", async () => {
    const x = await soldLetUnit(["Xaliimo", "Yaasiin"]);
    await rentPayment(x, { invoiceId: x.inv[2].id, receiptNumber: "RCP-2025-00303", paymentMonth: "2025-03", paidAt: "2025-03-10" });
    const pay = (await db.financialPayment.findFirstOrThrow({ where: { receiptNumber: "RCP-2025-00303" }, select: { id: true } })).id;
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") });
    await expect(db.$transaction((tx) => fixPaymentSplit(tx, { companyId: x.C, paymentId: pay, split: { RENT: 500 } }), LONG)).rejects.toThrow(/before the Unit was sold/);
    expect(await getOwnerBalance(x.buyer.userId, x.C, db as unknown as Tx)).toBe(0);
  });

  it("B9 Owner Charge: a repair dated before the handover, recorded after it, is not charged to the buyer", async () => {
    const x = await soldLetUnit(["Zahra", "Axmed"]);
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") });
    const cat = await db.expenseCategory.create({ data: { companyId: x.C, name: "Repairs" } as Prisma.ExpenseCategoryUncheckedCreateInput, select: { id: true } });
    const e = await db.expense.create({ data: { companyId: x.C, title: "Roof repair (March)", amount: 120, expenseDate: day("2025-03-20"), unitId: x.U, isOwnerChargeable: true, categoryId: cat.id }, select: { id: true } });
    const charge = (id: string, title: string, amount: number) =>
      db.$transaction((tx) => syncExpenseOwnerCharge(tx, { companyId: x.C, expenseId: id, expense: { title, amount, unitId: x.U, isOwnerChargeable: true } }), LONG);
    await expect(charge(e.id, "Roof repair (March)", 120)).rejects.toThrow(/before the Unit was sold/);
    expect(await getOwnerBalance(x.buyer.userId, x.C, db as unknown as Tx)).toBe(0);
    // A repair dated on or after the transfer date is the buyer's, as today.
    const e2 = await db.expense.create({ data: { companyId: x.C, title: "Lock (April)", amount: 40, expenseDate: day("2025-04-05"), unitId: x.U, isOwnerChargeable: true, categoryId: cat.id }, select: { id: true } });
    await charge(e2.id, "Lock (April)", 40);
    expect(await getOwnerBalance(x.buyer.userId, x.C, db as unknown as Tx)).toBe(-40);
  });

  /** An untenanted flat already in an association, listed and sold to three siblings. */
  async function siblingsSale() {
    const C = await company();
    const seller = await ownerLogin(C, "Barkhad");
    const s1 = await ownerLogin(C, "Cabdi");
    const s2 = await ownerLogin(C, "Deka");
    const s3 = await ownerLogin(C, "Eelmi");
    const U = await unit(C);
    await openOwnership(db as unknown as Tx, { unitId: U, companyId: C, ownerId: seller.userId, startDate: day("2024-01-01") });
    const assoc = await db.association.create({ data: { companyId: C, name: "Block S" }, select: { id: true } });
    await changeMembership(db as unknown as Tx, { companyId: C, associationId: assoc.id, effectiveFrom: day("2024-01-01"), attach: [U], quotas: [{ unitId: U, basisPoints: 10000 }] });
    await list(C, U, "2025-03-01");
    const deal = await closedDeal(C, U, s1.personId);
    const go = (extra: Record<string, unknown>) =>
      handover({ companyId: C, unitId: U, saleRef: deal, to: "assoc", target: { associationId: assoc.id }, transferDate: day("2025-04-01"), ...(extra as Partial<HandoverInput>) });
    return { C, U, s1, s2, s3, go };
  }

  it("B9 D8: joint ownership without a recorded residualShareHolder is refused, and nothing is written", async () => {
    const x = await siblingsSale();
    const before = await snapshot();
    await expect(x.go({ buyers: [{ personId: x.s1.personId, parts: 2, ownerShare: 6667 }, { personId: x.s2.personId, parts: 1, ownerShare: 3333 }] })).rejects.toMatchObject({ code: "RESIDUAL_HOLDER_REQUIRED" });
    expect(await snapshot()).toEqual(before);
  });

  it("B9 D8: a share set not computed by largest remainder (ties to the designated holder) is refused", async () => {
    const x = await siblingsSale();
    const before = await snapshot();
    // Thirds with Deka designated: largest remainder gives Deka the leftover basis point. 3334 to Cabdi is the caller's own arithmetic.
    await expect(x.go({
      residualShareHolder: x.s2.personId,
      buyers: [{ personId: x.s1.personId, parts: 1, ownerShare: 3334 }, { personId: x.s2.personId, parts: 1, ownerShare: 3333 }, { personId: x.s3.personId, parts: 1, ownerShare: 3333 }],
    })).rejects.toMatchObject({ code: "SHARES_NOT_LARGEST_REMAINDER" });
    // Basis points with no parts behind them cannot be reproduced, so they are refused too.
    await expect(x.go({
      residualShareHolder: x.s2.personId,
      buyers: [{ personId: x.s1.personId, ownerShare: 3333 }, { personId: x.s2.personId, ownerShare: 3334 }, { personId: x.s3.personId, ownerShare: 3333 }],
    })).rejects.toMatchObject({ code: "SHARES_NOT_LARGEST_REMAINDER" });
    expect(await snapshot()).toEqual(before);
  });

  it("B9 D8: three siblings by parts 1:1:1 with a designated holder: the holder carries the extra basis point, recorded on every Ownership of the set", async () => {
    const x = await siblingsSale();
    const r = await x.go({
      residualShareHolder: x.s2.personId,
      buyers: [{ personId: x.s1.personId, parts: 1 }, { personId: x.s2.personId, parts: 1 }, { personId: x.s3.personId, parts: 1 }],
    });
    expect(r.ownership.began.map((o) => [o.personId, o.ownerShare])).toEqual([[x.s1.personId, 3333], [x.s2.personId, 3334], [x.s3.personId, 3333]]);
    const rows = await db.ownership.findMany({
      where: { unitId: x.U, isActive: true },
      select: { personId: true, ownerShare: true, ownerShareParts: true, residualShareHolder: true },
      orderBy: { id: "asc" },
    } as never);
    expect(rows).toEqual([
      { personId: x.s1.personId, ownerShare: 3333, ownerShareParts: 1, residualShareHolder: x.s2.personId },
      { personId: x.s2.personId, ownerShare: 3334, ownerShareParts: 1, residualShareHolder: x.s2.personId },
      { personId: x.s3.personId, ownerShare: 3333, ownerShareParts: 1, residualShareHolder: x.s2.personId },
    ]);
    // ADR-018: the new fields stay out of a whole-record read, like personId and ownerShare.
    const whole = (await db.ownership.findFirst({ where: { unitId: x.U, isActive: true } })) as Record<string, unknown>;
    for (const k of ["residualShareHolder", "ownerShareParts", "personId", "ownerShare"]) expect(Object.keys(whole)).not.toContain(k);
  });

  it("B9 R6-LR-I-1: an active lease with a held deposit is disclosed at the handover and recorded on its Unit Events, with no tenant identity", async () => {
    const x = await soldLetUnit(["Fowsiya", "Guuleed"]);
    await rentPayment(x, { receiptNumber: "RCP-2025-00099", paymentMonth: "2025-01", paidAt: "2025-01-02", amount: 1000, allocatedRent: 0, allocatedDeposit: 1000 });
    const r = (await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") })) as unknown as { disclosure: unknown };
    const disclosure = {
      tenancy: { subjectToTenancy: true, depositHeld: true, leaseEndsOn: "2025-12-31T00:00:00.000Z" },
      disclosedTo: { sellers: [x.seller.personId], buyers: [x.buyer.personId] },
    };
    expect(r.disclosure).toEqual(disclosure);
    const events = await db.unitEvent.findMany({ where: { unitId: x.U }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    const ctx = events.map((e) => (e.summary as { context?: { disclosure?: unknown } }).context).filter((c) => !!c);
    expect(ctx.length).toBe(4); // sales ROLE_DETACHED, core OWNERSHIP_ENDED and _BEGAN, pm ROLE_ATTACHED
    for (const c of ctx) expect(c!.disclosure).toEqual(disclosure);
    const text = JSON.stringify(disclosure);
    expect(text).not.toContain(x.L.tenantId);
    expect(text).not.toContain("Hodan");
  });
  // ------------------------------------------------- brief 9 B1, reopened after the ledger re-review (N1 to N4)
  /** soldLetUnit, handed over on 1 April, then a third Owner by the OLD path (openOwnership) from 1 June. */
  async function soldThenChangedOldWay(names: [string, string, string]) {
    const x = await soldLetUnit([names[0], names[1]]);
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") });
    const third = await ownerLogin(x.C, names[2]);
    await openOwnership(db as unknown as Tx, { unitId: x.U, companyId: x.C, ownerId: third.userId, startDate: day("2025-06-01") });
    return { ...x, third };
  }

  it("B9 N1: a no-Invoice rent Payment whose month is not YYYY-MM ('March 2025') is refused on a handed-over Unit, not credited to the buyer", async () => {
    const x = await soldLetUnit(["Abshir", "Bisharo"]);
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") });
    const pay = await rentPayment(x, { receiptNumber: "RCP-2025-00401", paymentMonth: "March 2025", paidAt: "2025-04-20" });
    await expect(db.$transaction((tx) => recordPaymentInBooks(tx, { companyId: x.C, payment: pay, allocation: RENT_ONLY(500) }), LONG)).rejects.toThrow(/YYYY-MM/);
    expect(await getOwnerBalance(x.buyer.userId, x.C, db as unknown as Tx)).toBe(0);
  });

  it("B9 N2 (D3): after a later old-way change of Owner, a no-Invoice Payment for the seller's March is refused, not credited to the third Owner", async () => {
    const x = await soldThenChangedOldWay(["Caaliya", "Dalmar", "Faarax"]);
    const pay = await rentPayment(x, { receiptNumber: "RCP-2025-00402", paymentMonth: "2025-03", paidAt: "2025-06-20" });
    await expect(db.$transaction((tx) => recordPaymentInBooks(tx, { companyId: x.C, payment: pay, allocation: RENT_ONLY(500) }), LONG)).rejects.toThrow(/before the Unit was sold/);
    expect(await getOwnerBalance(x.third.userId, x.C, db as unknown as Tx)).toBe(0);
    // A month after the old-way change is the third Owner's, as today.
    const june = await rentPayment(x, { receiptNumber: "RCP-2025-00403", paymentMonth: "2025-06", paidAt: "2025-06-20" });
    await db.$transaction((tx) => recordPaymentInBooks(tx, { companyId: x.C, payment: june, allocation: RENT_ONLY(500) }), LONG);
    expect(await getOwnerBalance(x.third.userId, x.C, db as unknown as Tx)).toBe(500);
  });

  it("B9 N2 (D2): after a later old-way change of Owner, re-splitting the seller's credited March Payment is refused; the seller keeps the rent", async () => {
    const x = await soldLetUnit(["Gacal", "Hibo"]);
    const pay = await rentPayment(x, { invoiceId: x.inv[2].id, receiptNumber: "RCP-2025-00404", paymentMonth: "2025-03", paidAt: "2025-03-10" });
    await db.$transaction((tx) => postOwnerRentCollection(tx, { companyId: x.C, unitId: x.U, rentAmount: 500, referenceType: "PAYMENT", referenceId: pay.id }));
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") });
    const third = await ownerLogin(x.C, "Ilhaan");
    await openOwnership(db as unknown as Tx, { unitId: x.U, companyId: x.C, ownerId: third.userId, startDate: day("2025-06-01") });
    await expect(db.$transaction((tx) => fixPaymentSplit(tx, { companyId: x.C, paymentId: pay.id, split: { RENT: 500 } }), LONG)).rejects.toThrow(/before the Unit was sold/);
    expect(await getOwnerBalance(x.seller.userId, x.C, db as unknown as Tx)).toBe(500);
    expect(await getOwnerBalance(third.userId, x.C, db as unknown as Tx)).toBe(0);
  });

  it("B9 N3: an online (WaafiPay) payment for a late pre-handover Invoice is refused at initiation, before the provider is called; the buyer's month still reaches it", async () => {
    const x = await soldLetUnit(["Jamaal", "Kaafi"]);
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") });
    await booksFrom(x.C, "2025-01-01");
    const late = await invoice(x.C, x.U, x.L, "2025-03", 500); // raised after the handover, for the seller's month
    const pay = (invoiceId: string) => initiateInvoiceWaafiPayment({ companyId: x.C, invoiceId, tenantId: x.L.tenantId, phone: "612345678", fromTenantPortal: true });
    waafi.providerCalls = 0;
    await expect(pay(late.id)).rejects.toMatchObject({ code: "PERIOD_BEFORE_HANDOVER", message: expect.stringMatching(/before the Unit was sold/) });
    expect(waafi.providerCalls).toBe(0);
    expect(await db.waafiPayTransaction.count({ where: { invoiceId: late.id } })).toBe(0); // no charge was started
    expect(await getOwnerBalance(x.buyer.userId, x.C, db as unknown as Tx)).toBe(0);
    // April is the buyer's: the initiation reaches the provider as today (the stub answers by throwing).
    const april = await invoice(x.C, x.U, x.L, "2025-04", 500);
    await expect(pay(april.id)).rejects.toMatchObject({ code: "INITIATE_FAILED", message: "provider reached" });
    expect(waafi.providerCalls).toBe(1);
  });

  // ----- brief 11 S11 (round 7, R7-B1-1(c)) -----
  it("B11 R7-B1-1(c): the tenant portal does not list a payable pre-handover Invoice it would refuse to collect; settled history and the buyer's month stay; a kept link answers 404", async () => {
    const { getTenantInvoice, listTenantInvoices } = await import("@/controller/tenant/TenantInvoiceController");
    const x = await soldLetUnit(["Nasteexo", "Odawaa"]);
    // The tenant has a portal login.
    const login = await db.user.create({
      data: { email: `tenant-${new BSON.ObjectId().toHexString()}@example.test`, password: "x", name: "Hodan Ali", role: "TENANT", companyId: x.C },
      select: { id: true },
    });
    await db.tenant.update({ where: { id: x.L.tenantId }, data: { userId: login.id } });
    type Handler = (req: unknown, res: unknown) => Promise<unknown>;
    const call = async (handler: Handler, params: Record<string, string> = {}) => {
      let status = 0;
      let body: { data?: Array<{ invoiceNumber: string }> | { invoiceNumber: string } } = {};
      const res = { status: (s: number) => { status = s; return res; }, json: (b: typeof body) => { body = b; return res; } };
      await handler({ user: { id: login.id, companyId: x.C }, params, query: {} }, res);
      return { status, body };
    };
    const numbers = (r: Awaited<ReturnType<typeof call>>) => ((r.body.data as Array<{ invoiceNumber: string }>) ?? []).map((i) => i.invoiceNumber).sort();
    // Before the handover: the three settled months are listed, as today.
    const before = await call(listTenantInvoices);
    expect(before.status).toBe(200);
    expect(numbers(before)).toEqual(x.inv.map((_, i) => `INV-25-${String(invoiceSeq - 2 + i).padStart(6, "0")}`).sort());
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") });
    await booksFrom(x.C, "2025-01-01");
    // A March Invoice raised after the handover with 500 to pay (the seller's month: "Pay" would answer 409), and April's (the buyer's).
    const late = await invoice(x.C, x.U, x.L, "2025-03", 500);
    const april = await invoice(x.C, x.U, x.L, "2025-04", 500);
    const lateNumber = `INV-25-${String(invoiceSeq - 1).padStart(6, "0")}`;
    const aprilNumber = `INV-25-${String(invoiceSeq).padStart(6, "0")}`;
    const after = await call(listTenantInvoices);
    expect(after.status).toBe(200);
    expect(numbers(after)).not.toContain(lateNumber);
    expect(numbers(after)).toContain(aprilNumber);
    expect(numbers(after)).toHaveLength(4); // Jan, Feb, Mar (settled history) and April
    // A kept link to the hidden Invoice answers as if it did not exist; April's opens.
    expect((await call(getTenantInvoice, { invoiceId: late.id })).status).toBe(404);
    const opened = await call(getTenantInvoice, { invoiceId: april.id });
    expect(opened.status).toBe(200);
    expect((opened.body.data as { invoiceNumber: string }).invoiceNumber).toBe(aprilNumber);
    // The refusal itself stays as built (N3): the hidden Invoice still cannot be paid.
    await expect(initiateInvoiceWaafiPayment({ companyId: x.C, invoiceId: late.id, tenantId: x.L.tenantId, phone: "612345678", fromTenantPortal: true })).rejects.toMatchObject({ code: "PERIOD_BEFORE_HANDOVER" });
  });
  // ----- end brief 11 S11 -----

  it("B9 N4: the supplier-utility re-post posts an unposted late pre-handover Invoice to the SELLER's 2110, not the live Owner's", async () => {
    const x = await soldLetUnit(["Liibaan", "Maryan"]);
    await handover({ companyId: x.C, unitId: x.U, saleRef: x.deal, to: "pm", transferDate: day("2025-04-01") });
    await booksFrom(x.C, "2025-01-01");
    // A March Invoice raised after the handover whose first posting failed (never posted), with a charge from an in-house utility.
    const late = await invoice(x.C, x.U, x.L, "2025-03", 500);
    const water = await db.utilityCompany.create({ data: { name: "Water (in-house)", type: "WATER", parentCompanyId: x.C }, select: { id: true } });
    await db.utilityCharge.create({
      data: { companyId: x.C, unitId: x.U, leaseId: x.L.leaseId, tenantId: x.L.tenantId, utilityCompanyId: water.id, invoiceId: late.id, type: "WATER", periodStart: day("2025-03-01"), periodEnd: day("2025-03-31"), amount: 0 },
    });
    expect(await invoiceEntryOwners(x.C, late.id)).toBeNull();
    const r = await repostSupplierUtilities(x.C, { db: db as unknown as Tx, run: (work) => db.$transaction(work, LONG) });
    // `contended` joined the summary with the owner's ruling D: invoices another run held the
    // guard for, which are not failures and do not alarm.
    expect(r).toEqual({ invoices: 1, payments: 0, failed: 0, contended: 0 });
    expect(await invoiceEntryOwners(x.C, late.id)).toEqual([x.seller.userId]);
  });

  // ----- brief 16 P3-A: the Company sells a flat it owns itself (the Dayax story's March) -----
  it("the Company itself is the seller, the flat has no Ownership row, and the target is none: the buyer owns it; later the Association and Property Management each take it", async () => {
    const C = await company();
    const self = await ensureCompanySelfPerson(db as unknown as Tx, { companyId: C, name: "Handover Co" });
    const buyer = await ownerLogin(C, "Hodan");
    const U = await unit(C);
    await list(C, U, "2025-01-15");
    const deal = (await db.deal.create({ data: { ...dealData(C, U, buyer.personId, "CLOSED"), sellerPersonId: self }, select: { id: true } })).id;
    expect(await db.ownership.count({ where: { unitId: U } })).toBe(0);

    const before = await snapshot();
    const r = await handover({ companyId: C, unitId: U, saleRef: deal, to: "none", transferDate: day("2025-03-20") });
    const after = await snapshot();
    expectNothingDeleted(before, after);

    expect(r).toMatchObject({ to: "none", attached: null, detached: { module: "sales", outcome: "DETACHED" } });
    expect(r.ownership.ended).toEqual([]);
    expect(r.ownership.began).toMatchObject([{ personId: buyer.personId, ownerId: buyer.userId, ownerShare: 10000 }]);
    expect(r.disclosure.disclosedTo).toEqual({ sellers: [self], buyers: [buyer.personId] });
    // pm's listener ran with nothing to end, and the flat is in no other business.
    expect(r.listeners.pm).toMatchObject({ mandateImplemented: false });
    expect(await db.ownership.findMany({ where: { unitId: U }, select: { personId: true, ownerId: true, isActive: true, startDate: true, endDate: true } })).toEqual([
      { personId: buyer.personId, ownerId: buyer.userId, isActive: true, startDate: day("2025-03-20"), endDate: null },
    ]);
    expect((await db.salesInventoryItem.findMany({ where: { unitId: U } })).map((i) => i.effectiveTo?.toISOString())).toEqual(["2025-03-20T00:00:00.000Z"]);
    expect(await db.rentalUnit.count({ where: { unitId: U } })).toBe(0);
    expect(await db.assocUnit.count({ where: { unitId: U } })).toBe(0);
    // The history reads as one handover, to no business.
    const history = await readUnitHistory(db as unknown as Tx, { companyId: C, unitId: U });
    expect(history.events.filter((e) => e.handover).every((e) => e.handover?.to === "none")).toBe(true);
    expect(history.events.some((e) => e.handover)).toBe(true);

    // June: the Association takes the flat through its own writer. September: Property Management does.
    const assoc = await db.association.create({ data: { companyId: C, name: "Dayax Owners" }, select: { id: true } });
    await db.$transaction((tx) => changeMembership(tx, { companyId: C, associationId: assoc.id, effectiveFrom: day("2025-06-14"), attach: [U], quotas: [{ unitId: U, basisPoints: 10000 }] }));
    expect(await db.assocUnit.count({ where: { unitId: U, associationId: assoc.id } })).toBe(1);
    await db.$transaction((tx) => attachRentalUnit(tx, { companyId: C, unitId: U, effectiveFrom: day("2025-07-01") }));
    expect(await db.rentalUnit.count({ where: { unitId: U } })).toBe(1);
    // The buyer is still the one Owner.
    expect(await db.ownership.count({ where: { unitId: U, isActive: true, personId: buyer.personId } })).toBe(1);
  });

  it("an ordinary Person as the seller with no Ownership row is still refused, and nothing is written (brief 16 P3-A)", async () => {
    const C = await company();
    const typed = await createPerson(db as unknown as Tx, { companyId: C, origin: "RECORDED", identity: { name: "Handover Co" } });
    const buyer = await ownerLogin(C, "Hodan");
    const U = await unit(C);
    await list(C, U, "2025-01-15");
    const deal = (await db.deal.create({ data: { ...dealData(C, U, buyer.personId, "CLOSED"), sellerPersonId: typed }, select: { id: true } })).id;
    const before = await snapshot();
    await expect(handover({ companyId: C, unitId: U, saleRef: deal, to: "none", transferDate: day("2025-03-20") })).rejects.toMatchObject({ code: "NO_RECORDED_SELLER" });
    expect(await snapshot()).toEqual(before);
  });

});
