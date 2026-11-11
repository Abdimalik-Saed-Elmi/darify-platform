import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { BSON, MongoClient, type Db as MongoDb } from "mongodb";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { COMPANY_TIME_ZONE_PORTS } from "@/routes/company-time-zone.ports";
import { setBooksStartDate } from "@/services/books/accounting.service";
import { getBooksSettings, getBooksStartDate } from "@/services/books/books.service";
import { autoGenerateInvoicesForCompany } from "@/services/financial/auto-invoice.service";
import { bulkGenerateInvoices } from "@/services/financial/bulk-invoice-generate.service";
import { createPayment } from "@/controller/admin/financial/PaymentController";
import { makeUpdateCompanyProfile } from "@/controller/admin/setting/CompanyProfileController";
import { makeUpdateCompany } from "@/controller/global/company/CompanyController";
import { createAssocBudget, runLevyRun } from "@/areas/assoc/levy-run.service";
import { TIMEZONE_LOCKED_MESSAGE } from "@/areas/platform/company-time-zone";
import { bulkInvoiceGenerateSchema } from "@/validation/admin/financial/FinancialValidation";
import { businessDayKey } from "@/utils/business-timezone";

/**
 * Brief 15 A, the proof that counts: a rent run (the bulk run and auto-invoice), a levy run and a
 * payment, against a REAL local mongod, with the clock at 00:30, 02:59 and 12:00 in Africa/Mogadishu
 * on 1 December 2025 (21:30Z and 23:59Z on 30 November, and 09:00Z on 1 December). Each must land on
 * the Company's day and month: the invoice period and due date, the levy period and due date, and the
 * payment's day. The Books Start Date is 1 December, so a payment captured from the clock at 00:30
 * local (still 30 November in UTC) is the start day and posts; a payment at 23:59 local on
 * 30 November is before it and is refused.
 *
 * Then the lock (R10-R9(a)): before the Company's first Journal Entry both write paths may change the
 * zone; after it both refuse with the contact-support sentence, and re-sending the same zone saves.
 *
 * Runs only when TIER2_INDEX_TEST_URL is set, against 127.0.0.1 (the switch the other *.mongo.test.ts
 * files use). Its own database (b15_tz_business_day_test). Run it under TZ=UTC and under
 * TZ=Africa/Mogadishu: the process zone must not matter (src/utils/process-zone.ts).
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b15_tz_business_day_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const ZONE = "Africa/Mogadishu";

const label = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d));

const app = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, {
    get: (_t, prop) => {
      const v = app.db[prop];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(app.db) : v;
    },
  }),
}));

registerBooksModulePorts();

type Res = { statusCode: number; body: any };
function fakeRes(): Res & { status(n: number): any; json(b: unknown): any } {
  const r: any = { statusCode: 0, body: null };
  r.status = (n: number) => ((r.statusCode = n), r);
  r.json = (b: unknown) => ((r.body = b), r);
  return r;
}

const CLOCKS = [
  { name: "00:30 local on the 1st", at: "2025-11-30T21:30:00.000Z" },
  { name: "02:59 local on the 1st", at: "2025-11-30T23:59:00.000Z" },
  { name: "12:00 local on the 1st", at: "2025-12-01T09:00:00.000Z" },
];

describe.skipIf(!local)("Brief 15 A: the Company's day, on a real mongod", () => {
  let mc: MongoClient;
  let raw: MongoDb;
  let db: PrismaClient;
  vi.setConfig({ testTimeout: 300_000, hookTimeout: 300_000 });

  const COLLECTIONS = [
    "Company", "CompanySettings", "User", "Building", "Unit", "Ownership", "Tenant", "Lease", "LeaseTenant", "Invoice", "RentSchedule",
    "FinancialPayment", "PaymentMethod", "Account", "AccountTransaction", "OwnerLedgerTransaction", "UnitFeeSettings", "UtilityCharge",
    "JournalEntry", "JournalLine", "LedgerAccount", "BooksSettings", "PostingFailure", "DocumentNumberCounter", "AuditLog",
    "assoc_associations", "assoc_units", "assoc_quotas", "assoc_budgets", "assoc_budget_months", "assoc_levy_runs", "assoc_levies",
    "assoc_levy_exclusions", "core_persons", "pm_rental_units", "pm_rental_profiles", "pm_management_mandates",
  ];

  beforeAll(async () => {
    mc = new MongoClient(URL!);
    await mc.connect();
    raw = mc.db(DB);
    await raw.dropDatabase();
    for (const c of COLLECTIONS) await raw.createCollection(c);
    await raw.collection("JournalEntry").createIndex({ postingKey: 1 }, { unique: true, partialFilterExpression: { postingKey: { $type: "string" } } });
    await raw.collection("LedgerAccount").createIndex({ uniqueKey: 1 }, { unique: true, partialFilterExpression: { uniqueKey: { $type: "string" } } });
    await raw.collection("DocumentNumberCounter").createIndex({ companyId: 1, kind: 1, period: 1 }, { unique: true });
    await raw.collection("assoc_levy_runs").createIndex({ associationId: 1, periodStart: 1 }, { unique: true });
    await raw.collection("assoc_budgets").createIndex({ associationId: 1, periodStart: 1 }, { unique: true });
    await raw.collection("assoc_budget_months").createIndex({ associationId: 1, month: 1 }, { unique: true });
    await raw.collection("assoc_levies").createIndex({ associationId: 1, levyNumber: 1 }, { unique: true });
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
    app.db = db as unknown as Record<string | symbol, unknown>;
  });
  afterAll(async () => {
    vi.useRealTimers();
    await db?.$disconnect();
    await raw?.dropDatabase();
    await mc?.close();
  });
  beforeEach(async () => {
    vi.useRealTimers();
    for (const c of COLLECTIONS) await raw.collection(c).deleteMany({});
  });

  const at = (instant: string) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(instant) });
  };

  async function company(timezone = ZONE) {
    const c = await db.company.create({
      data: { name: "Hamar Homes", businessType: "PROPERTY_MANAGEMENT", phone: "000", email: `co-${new BSON.ObjectId().toHexString()}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone } as Prisma.CompanyUncheckedCreateInput,
      select: { id: true },
    });
    await db.companySettings.create({ data: { companyId: c.id, invoiceDueDay: 5 } as Prisma.CompanySettingsUncheckedCreateInput });
    return c.id;
  }
  async function letUnit(companyId: string, buildingId: string, unitNumber: string) {
    const u = await db.unit.create({ data: { unitNumber, floorNumber: 1, companyId, buildingId } as Prisma.UnitUncheckedCreateInput, select: { id: true } });
    const t = await db.tenant.create({ data: { companyId, displayName: `Tenant ${unitNumber}`, isActive: true } as Prisma.TenantUncheckedCreateInput, select: { id: true } });
    const l = await db.lease.create({
      data: { companyId, unitId: u.id, startDate: label("2025-01-01"), endDate: null, rentAmount: 500, status: "ACTIVE", occupantType: "TENANT" } as Prisma.LeaseUncheckedCreateInput,
      select: { id: true },
    });
    await db.leaseTenant.create({ data: { leaseId: l.id, tenantId: t.id, role: "PRIMARY" } as Prisma.LeaseTenantUncheckedCreateInput });
    return { unitId: u.id, tenantId: t.id, leaseId: l.id };
  }
  /** An association of one Unit, its one Owner at 10000 bp (the levy-run.mongo.test.ts shape). */
  async function association(companyId: string, unitId: string) {
    const A = new BSON.ObjectId();
    const C = new BSON.ObjectId(companyId);
    const U = new BSON.ObjectId(unitId);
    await raw.collection("assoc_associations").insertOne({ _id: A, companyId: C, name: "Hodan Towers Owners", periodApportionment: "WHOLE_PERIOD", isDeleted: false });
    await raw.collection("assoc_units").insertOne({ companyId: C, associationId: A, unitId: U, effectiveFrom: label("2025-01-01"), effectiveTo: null });
    await raw.collection("assoc_quotas").insertOne({ companyId: C, associationId: A, unitId: U, basisPoints: 10_000, effectiveFrom: label("2025-01-01"), effectiveTo: null });
    await raw.collection("Ownership").insertOne({
      companyId: C, unitId: U, ownerId: new BSON.ObjectId(), personId: new BSON.ObjectId(), ownerShare: 10_000, startDate: label("2024-01-01"), endDate: null,
      occupancyType: "VACANT", isActive: true, isDeleted: false, createdAt: label("2024-01-01"), updatedAt: label("2024-01-01"),
    });
    return A.toHexString();
  }

  describe.each(CLOCKS)("$name ($at)", ({ at: instant }) => {
    it("the bulk run, auto-invoice, a levy run and a payment all land on 1 December, the Company's day", async () => {
      const C = await company();
      const building = await db.building.create({ data: { name: "Waberi Heights", companyId: C } as Prisma.BuildingUncheckedCreateInput, select: { id: true } });
      const a = await letUnit(C, building.id, "101");
      const b = await letUnit(C, building.id, "102");
      const levyUnit = await db.unit.create({ data: { unitNumber: "201", floorNumber: 2, companyId: C, buildingId: building.id } as Prisma.UnitUncheckedCreateInput, select: { id: true } });
      const associationId = await association(C, levyUnit.id);
      const method = await db.paymentMethod.create({ data: { companyId: C, name: "Cash" } as Prisma.PaymentMethodUncheckedCreateInput, select: { id: true } });
      const cash = await db.account.create({ data: { companyId: C, name: "Cash box", type: "CASH", balance: 0, openingBalance: 0 } as Prisma.AccountUncheckedCreateInput, select: { id: true } });

      at(instant);

      // The Books Start Date, set today: stored as the date label, opening at Mogadishu's midnight.
      await setBooksStartDate(C, "2025-12-01");
      expect(iso((await getBooksSettings(db as never, C))?.booksStartDate)).toBe("2025-12-01T00:00:00.000Z");
      expect(iso(await getBooksStartDate(db as never, C))).toBe("2025-11-30T21:00:00.000Z");

      // The bulk run: the period as the screen sends it ("YYYY-MM-DD", through the route's own schema).
      const body = bulkInvoiceGenerateSchema.parse({
        periodStart: "2025-12-01",
        periodEnd: "2025-12-31",
        selections: [{ leaseId: b.leaseId, includeRent: true, includeSecurityDeposit: false, includeBackRent: false }],
      });
      const bulk = await bulkGenerateInvoices(C, body.periodStart, body.periodEnd, body.selections, undefined, body.dueDate, {});
      expect(bulk.errors).toEqual([]);
      expect(bulk.createdCount).toBe(1);
      const bulkInvoice = await db.invoice.findFirstOrThrow({ where: { leaseId: b.leaseId } });
      expect(iso(bulkInvoice.periodStartDate)).toBe("2025-12-01T00:00:00.000Z");
      expect(iso(bulkInvoice.periodEndDate)).toBe("2025-12-31T00:00:00.000Z");
      expect(iso(bulkInvoice.dueDate)).toBe("2025-12-05T00:00:00.000Z");

      // Auto-invoice: the month is the Company's (December), not the UTC day's (November at 00:30 and 02:59).
      const auto = await autoGenerateInvoicesForCompany(C);
      expect(auto.createdCount).toBe(1);
      const autoInvoice = await db.invoice.findFirstOrThrow({ where: { leaseId: a.leaseId } });
      expect(iso(autoInvoice.periodStartDate)).toBe("2025-12-01T00:00:00.000Z");
      expect(iso(autoInvoice.periodEndDate)).toBe("2025-12-31T00:00:00.000Z");
      expect(iso(autoInvoice.dueDate)).toBe("2025-12-05T00:00:00.000Z");
      // Lease B already has December, so the rent run billed it once.
      expect(await db.invoice.count({ where: { leaseId: b.leaseId } })).toBe(1);

      // A levy run for the Company's month: its period and due date are the Company's dates, and it posts.
      await createAssocBudget({ companyId: C, associationId, periodStart: label("2025-12-01"), totalMinor: 120_000 });
      const levy = await runLevyRun({ companyId: C, associationId, periodStart: label("2025-12-01") });
      expect(levy.status).toBe("CREATED");
      expect(levy.levies).toHaveLength(1);
      expect(iso(levy.run.periodStart)).toBe("2025-12-01T00:00:00.000Z");
      expect(iso(levy.run.dueDate)).toBe("2025-12-05T00:00:00.000Z");
      expect(levy.levies[0].levyNumber).toBe("LVY-2025-00001");
      const levyEntry = await db.journalEntry.findFirstOrThrow({ where: { companyId: C, sourceType: "ASSOC_LEVY" } });
      expect(businessDayKey(levyEntry.date, ZONE)).toBe("2025-12-01");

      // A payment captured from the clock: its day is 1 December in Mogadishu, the Books Start Date, so it posts.
      const now = new Date(instant);
      const res = fakeRes();
      await createPayment(
        { user: { id: new BSON.ObjectId().toHexString(), companyId: C, role: "ADMIN" }, body: {
          invoiceId: autoInvoice.id, tenantId: a.tenantId, amount: 500, paymentMethodId: method.id, accountId: cash.id,
          paymentMonth: "2025-12", paidAt: now.toISOString(),
        } } as never,
        res as never,
      );
      expect(res.body?.error ?? null).toBeNull();
      expect(res.statusCode).toBe(201);
      const payment = await db.financialPayment.findFirstOrThrow({ where: { invoiceId: autoInvoice.id } });
      expect(iso(payment.paidAt)).toBe(instant);
      expect(businessDayKey(payment.paidAt, ZONE)).toBe("2025-12-01");
      expect(payment.paymentMonth).toBe("2025-12");
      const paymentEntry = await db.journalEntry.findFirstOrThrow({ where: { companyId: C, sourceId: payment.id } });
      expect(businessDayKey(paymentEntry.date, ZONE)).toBe("2025-12-01");

      // One minute before Mogadishu's midnight on 30 November is before the Books Start Date: refused.
      const before = fakeRes();
      await createPayment(
        { user: { id: new BSON.ObjectId().toHexString(), companyId: C, role: "ADMIN" }, body: {
          invoiceId: bulkInvoice.id, tenantId: b.tenantId, amount: 100, paymentMethodId: method.id, accountId: cash.id,
          paymentMonth: "2025-12", paidAt: "2025-11-30T20:59:00.000Z",
        } } as never,
        before as never,
      );
      expect(before.statusCode).toBe(400);
      expect(String(before.body?.error)).toContain("before the Books Start Date (2025-12-01)");
    });
  });

  it("the lock: both write paths may change the zone until the first Journal Entry, then refuse with the contact-support sentence", async () => {
    const C = await company();
    const profile = makeUpdateCompanyProfile(COMPANY_TIME_ZONE_PORTS);
    const platform = makeUpdateCompany(COMPANY_TIME_ZONE_PORTS);
    const admin = { id: new BSON.ObjectId().toHexString(), companyId: C, role: "ADMIN", email: "a@x.test" };
    const staff = { id: new BSON.ObjectId().toHexString(), role: "GLOBAL_ADMIN", email: "s@x.test" };
    const viaProfile = async (timezone: unknown) => {
      const res = fakeRes();
      await profile({ user: admin, body: { timezone }, ip: "127.0.0.1", get: () => "test" } as never, res as never);
      return res;
    };
    const viaPlatform = async (timezone: unknown) => {
      const res = fakeRes();
      await platform({ user: staff, params: { id: C }, body: { timezone }, ip: "127.0.0.1", get: () => "test" } as never, res as never);
      return res;
    };
    const zone = async () => (await db.company.findUniqueOrThrow({ where: { id: C } })).timezone;

    // Not on the list: an abbreviation, an offset, another case, an alias ICU accepts.
    for (const bad of ["EAT", "+03:00", "africa/mogadishu", "US/Eastern", "Mogadishu Time"]) {
      const r = await viaProfile(bad);
      expect(r.statusCode, bad).toBe(400);
      expect(r.body.code).toBe("TIMEZONE_INVALID");
      expect((await viaPlatform(bad)).statusCode, bad).toBe(400);
    }
    expect(await zone()).toBe(ZONE);
    // Ledger review F3: a zone west of UTC is refused on both paths until labels are read by their UTC parts.
    const west = await viaProfile("America/New_York");
    expect(west.statusCode).toBe(400);
    expect(west.body.code).toBe("TIMEZONE_UNSUPPORTED");
    expect((await viaPlatform("America/New_York")).statusCode).toBe(400);
    expect(await zone()).toBe(ZONE);

    // Before any posting, both paths may change it.
    expect((await viaProfile("Africa/Nairobi")).statusCode).toBe(200);
    expect(await zone()).toBe("Africa/Nairobi");
    expect((await viaPlatform(ZONE)).statusCode).toBe(200);
    expect(await zone()).toBe(ZONE);

    // The first Journal Entry, in any book (here an association's).
    await raw.collection("JournalEntry").insertOne({ companyId: new BSON.ObjectId(C), bookRef: "assoc:x", date: label("2025-12-01"), memo: "first", sourceType: "ASSOC_LEVY" });

    for (const r of [await viaProfile("Africa/Nairobi"), await viaPlatform("Africa/Nairobi")]) {
      expect(r.statusCode).toBe(409);
      expect(r.body).toEqual({ success: false, error: TIMEZONE_LOCKED_MESSAGE, code: "TIMEZONE_LOCKED" });
    }
    expect(TIMEZONE_LOCKED_MESSAGE).toContain("Contact support");
    expect(await zone()).toBe(ZONE);
    // A form that re-sends every field, the zone unchanged, still saves.
    expect((await viaProfile(ZONE)).statusCode).toBe(200);
    expect((await viaPlatform(ZONE)).statusCode).toBe(200);
  });

  it("ledger review F1: a platform update that leaves the zone out leaves it alone, before and after the lock", async () => {
    const C = await company("Africa/Nairobi");
    const platform = makeUpdateCompany(COMPANY_TIME_ZONE_PORTS);
    const staff = { id: new BSON.ObjectId().toHexString(), role: "GLOBAL_ADMIN", email: "s@x.test" };
    const rename = async (name: string) => {
      const res = fakeRes();
      await platform({ user: staff, params: { id: C }, body: { name, isActive: true }, ip: "127.0.0.1", get: () => "test" } as never, res as never);
      return res;
    };
    expect((await rename("Hamar Homes II")).statusCode).toBe(200);
    expect((await db.company.findUniqueOrThrow({ where: { id: C } })).timezone).toBe("Africa/Nairobi");
    await raw.collection("JournalEntry").insertOne({ companyId: new BSON.ObjectId(C), date: label("2025-12-01"), memo: "first", sourceType: "MANUAL" });
    const after = await rename("Hamar Homes III");
    expect(after.statusCode).toBe(200);
    const row = await db.company.findUniqueOrThrow({ where: { id: C } });
    expect(row.timezone).toBe("Africa/Nairobi");
    expect(row.name).toBe("Hamar Homes III");
  });
});
