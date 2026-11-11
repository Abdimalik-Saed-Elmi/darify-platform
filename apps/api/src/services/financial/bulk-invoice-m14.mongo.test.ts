import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";

/**
 * M14 (Brief 14 H ledger review 2, G4) against a REAL local mongod through the real Prisma client,
 * synthetic data only. Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1
 * (the switch the other *.mongo.test.ts use), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27254/?replicaSet=rs0&directConnection=true npx vitest run src/services/financial/bulk-invoice-m14.mongo.test.ts
 * Its own database: the schema is pushed once (`prisma db push`, as a release does), the release's
 * partial unique indexes are applied (applyPartialUniqueIndexes, as scripts/indexes-up.ts does), and
 * every collection is emptied before each case. The app's Prisma client is pointed at it before the
 * service is first imported.
 *
 * The app's client is wrapped (vi.mock below) only to make the race certain: both runs are held
 * after their overlap check (prepareUtilityCharge's findFirst found nothing) until both have made
 * it, so both go on to write. Without the hold the two runs interleave by chance.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b15_m14_bulk_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = local ? URL!.replace(/\/(\?|$)/, `/${DB}$1`) : "";
const INDEX = "UtilityCharge_companyId_unitId_type_periodStart_key";

type Args = { where?: Record<string, unknown>; data?: Record<string, unknown> } | undefined;
const gate = vi.hoisted(() => ({
  /** Hold every overlap check until this many have been made (0: no hold). */
  holdFor: 0,
  arrived: 0,
  open: null as null | (() => void),
  opened: null as null | Promise<void>,
  /** Throw from every UtilityCharge create (the global client and every transaction client). */
  failChargeCreate: false,
  /** Run once after an overlap check found nothing, before the caller writes (review F2: a competitor commits there). */
  onArrive: null as null | (() => Promise<void>),
}));

vi.mock("@/lib/prisma", async () => {
  const actual = (await vi.importActual<{ default: PrismaClient }>("@/lib/prisma")).default as unknown as Record<string | symbol, unknown>;
  const bind = (t: Record<string | symbol, unknown>, p: string | symbol) => {
    const v = t[p];
    return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
  };
  const isOverlapCheck = (args: Args) => {
    const w = args?.where;
    const start = w?.periodStart as { lte?: unknown } | undefined;
    return !!w && !!start?.lte && !("amount" in w);
  };
  const failing = () => new Error("injected: the process stopped between the Invoice and its Utility Charges");
  const chargeDelegate = (d: Record<string | symbol, unknown>, global: boolean) =>
    new Proxy(d, {
      get: (t, p) => {
        if (p === "create") {
          return async (args: Args) => {
            if (gate.failChargeCreate) throw failing();
            return (t.create as (a: Args) => Promise<unknown>)(args);
          };
        }
        if (p === "findFirst" && global) {
          return async (args: Args) => {
            const out = await (t.findFirst as (a: Args) => Promise<unknown>)(args);
            if (gate.holdFor > 0 && isOverlapCheck(args)) {
              gate.arrived++;
              if (gate.arrived >= gate.holdFor) gate.open?.();
              await gate.opened;
            }
            if (gate.onArrive && isOverlapCheck(args)) {
              const once = gate.onArrive;
              gate.onArrive = null;
              await once();
            }
            return out;
          };
        }
        return bind(t, p);
      },
    });
  const txProxy = (tx: Record<string | symbol, unknown>) =>
    new Proxy(tx, { get: (t, p) => (p === "utilityCharge" ? chargeDelegate(t[p] as Record<string | symbol, unknown>, false) : bind(t, p)) });
  const client = new Proxy(actual, {
    get: (t, p) => {
      if (p === "utilityCharge") return chargeDelegate(t[p] as Record<string | symbol, unknown>, true);
      if (p === "$transaction") {
        return (work: unknown, options?: unknown) =>
          typeof work === "function"
            ? (t.$transaction as (fn: unknown, o?: unknown) => Promise<unknown>).call(t, (tx: Record<string | symbol, unknown>) => (work as (tx: unknown) => unknown)(txProxy(tx)), options)
            : (t.$transaction as (w: unknown, o?: unknown) => Promise<unknown>).call(t, work, options);
      }
      return bind(t, p);
    },
  });
  return { default: client };
});

type Service = typeof import("./bulk-invoice-generate.service");

describe.skipIf(!local)("M14 on a real mongod: a bulk rent run bills a utility once", { timeout: 120_000 }, () => {
  let prisma: PrismaClient;
  let svc: Service;
  let ids: { companyId: string; unitId: string; leaseId: string };
  const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

  beforeAll(async () => {
    process.env.DATABASE_URL = dbUrl;
    const { spawnSync } = await import("child_process");
    const path = await import("path");
    const root = path.resolve(__dirname, "..", "..", "..");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: dbUrl },
      encoding: "utf8",
      timeout: 300_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    prisma = (await import("@/lib/prisma")).default as unknown as PrismaClient;
    svc = await import("./bulk-invoice-generate.service");
    // The release's index step (scripts/indexes-up.ts), with a cutoff before every document here.
    const { applyPartialUniqueIndexes } = await import("@/lib/partial-unique-indexes");
    const out = await applyPartialUniqueIndexes((command) => prisma.$runCommandRaw(command as never), new Date("2020-01-01T00:00:00Z"));
    if (!out.ok) throw new Error(`indexes-up failed: ${JSON.stringify(out.reports)}`);
  }, 320_000);

  afterAll(async () => {
    await prisma?.$runCommandRaw({ dropDatabase: 1 });
    await prisma?.$disconnect();
  }, 60_000);

  beforeEach(async () => {
    gate.holdFor = 0;
    gate.arrived = 0;
    gate.failChargeCreate = false;
    gate.onArrive = null;
    gate.opened = new Promise<void>((resolve) => {
      gate.open = resolve;
      // Never hang: a hold that is not met opens after 20 s, and the case then fails on `arrived`.
      setTimeout(resolve, 20_000);
    });
    const list = (await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true })) as { cursor: { firstBatch: Array<{ name: string }> } };
    for (const { name } of list.cursor.firstBatch) {
      if (!name.startsWith("system.")) await prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] });
    }
    const company = await prisma.company.create({
      data: { name: "Hamar Homes (invented)", businessType: "PROPERTY_MANAGEMENT", phone: "+252610000000", email: "m14@example.test", country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu" },
    });
    const building = await prisma.building.create({ data: { companyId: company.id, name: "Waberi Heights" } });
    const unit = await prisma.unit.create({ data: { companyId: company.id, buildingId: building.id, unitNumber: "101", floorNumber: 1 } });
    const tenant = await prisma.tenant.create({ data: { companyId: company.id, displayName: "Asha Flat" } });
    const lease = await prisma.lease.create({
      data: { companyId: company.id, unitId: unit.id, status: "ACTIVE", startDate: day(2025, 1, 1), endDate: null, rentAmount: 100, paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit: 0, currency: "USD" },
    });
    // endDate written as null: on MongoDB `where: { endDate: null }` (the preview's open-ended lease)
    // does not match a field never written, and the app writes it.
    await prisma.leaseTenant.create({ data: { leaseId: lease.id, tenantId: tenant.id, role: "PRIMARY", isActive: true } });
    await prisma.utilityCompany.create({
      data: { name: "Jubba Water (invented)", type: "WATER", phone: "+252610000001", unitLabel: "m³", isOwnCompanyUtility: true, ratePerUnit: 1.5, assignedBuildingIds: [], parentCompanyId: company.id, isActive: true },
    });
    // Settings and the invoice counter exist before the runs, as on any Company that has billed before.
    const { getOrCreateCompanySettings } = await import("@/utils/company-settings");
    await getOrCreateCompanySettings(company.id);
    ids = { companyId: company.id, unitId: unit.id, leaseId: lease.id };
  }, 60_000);

  const march = () =>
    svc.bulkGenerateInvoices(ids.companyId, day(2025, 3, 1), day(2025, 3, 31), [
      { leaseId: ids.leaseId, includeRent: true, includeBackRent: false, includeSecurityDeposit: false, utilities: [{ type: "WATER", currentReading: 10 }] },
    ], undefined, undefined, { utilitiesMonth: "2025-03" });
  const charges = () => prisma.utilityCharge.findMany({ where: { companyId: ids.companyId, isDeleted: false } });
  const invoices = () => prisma.invoice.findMany({ where: { companyId: ids.companyId } });

  it("the release's index list carries the M14 index, and it is built on UtilityCharge", async () => {
    const { PARTIAL_UNIQUE_INDEXES } = await import("@/lib/partial-unique-indexes");
    expect(PARTIAL_UNIQUE_INDEXES.map((i) => i.name)).toContain(INDEX);
    const res = (await prisma.$runCommandRaw({ listIndexes: "UtilityCharge" })) as { cursor: { firstBatch: Array<{ name: string; unique?: boolean }> } };
    expect(res.cursor.firstBatch).toEqual(expect.arrayContaining([expect.objectContaining({ name: INDEX, unique: true })]));
  });

  it("two bulk generates at once for the same lease and period: exactly one charge and one Invoice; the other run is the overlap refusal", async () => {
    gate.holdFor = 2;
    const results = await Promise.allSettled([march(), march()]);
    expect(gate.arrived).toBe(2); // both runs passed the overlap check before either wrote
    const all = await charges();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ type: "WATER", amount: 15, unitId: ids.unitId });
    const inv = await invoices();
    expect(inv).toHaveLength(1);
    expect(inv[0]).toMatchObject({ totalAmount: 115, rentAmount: 100, waterAmount: 15, id: all[0].invoiceId });
    const outcomes = results.map((r) => (r.status === "fulfilled" ? r.value : { rejected: String(r.reason) }));
    console.log(`M14 race: ${JSON.stringify(outcomes)}`);
    expect(outcomes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ createdCount: 1, errors: [] }),
        expect.objectContaining({ createdCount: 0, errors: [{ leaseId: ids.leaseId, message: "This unit already has a water charge for that period" }] }),
      ]),
    );
  });

  it("a throw injected between the Invoice and its charges: nothing is written (no Invoice, no charge, no number taken)", async () => {
    gate.failChargeCreate = true;
    await expect(march()).rejects.toThrow(/injected/);
    expect(await invoices()).toEqual([]);
    expect(await charges()).toEqual([]);
    const counters = await prisma.documentNumberCounter.findMany({ where: { companyId: ids.companyId } });
    expect(counters.every((c) => c.lastNumber === 0)).toBe(true);
    // The re-run, with nothing in the way, bills once.
    gate.failChargeCreate = false;
    const again = await march();
    expect(again).toMatchObject({ createdCount: 1, errors: [] });
    expect(await charges()).toHaveLength(1);
    expect(await invoices()).toHaveLength(1);
  });

  it("a second charge for the same Unit, type and period is refused by the index; a deleted charge does not count", async () => {
    const base = { companyId: ids.companyId, unitId: ids.unitId, leaseId: ids.leaseId, tenantId: (await prisma.leaseTenant.findFirstOrThrow({ where: { leaseId: ids.leaseId } })).tenantId, type: "WATER" as const, periodStart: day(2025, 3, 1), periodEnd: day(2025, 3, 31), amount: 15 };
    const first = await prisma.utilityCharge.create({ data: base });
    await expect(prisma.utilityCharge.create({ data: base })).rejects.toMatchObject({ code: "P2002" });
    // Another type, or another period, is a different charge.
    await expect(prisma.utilityCharge.create({ data: { ...base, type: "ELECTRICITY" } })).resolves.toBeTruthy();
    await expect(prisma.utilityCharge.create({ data: { ...base, periodStart: day(2025, 4, 1), periodEnd: day(2025, 4, 30) } })).resolves.toBeTruthy();
    // Soft-deleting (cancelling) the first frees its slot for a corrected charge.
    await prisma.utilityCharge.update({ where: { id: first.id }, data: { isDeleted: true } });
    await expect(prisma.utilityCharge.create({ data: base })).resolves.toBeTruthy();
  });

  // ----- M14 ledger review F1 and F2: the single-invoice create and the invoice period change -----
  type Res = { status: number; json: { success: boolean; error?: string } };
  const call = async (handler: string, body: unknown, params: Record<string, string> = {}): Promise<Res> => {
    const ctl = (await import("@/controller/admin/financial/InvoiceController")) as unknown as Record<string, (req: unknown, res: unknown) => Promise<unknown>>;
    const out: Res = { status: 200, json: { success: false } };
    const res = { status(c: number) { out.status = c; return res; }, json(b: Res["json"]) { out.json = b; return res; } };
    await ctl[handler]({ params, query: {}, body, user: { id: "000000000000000000000a01", companyId: ids.companyId, role: "ADMIN" }, headers: {}, get: () => undefined }, res);
    return out;
  };
  const tenantId = async () => (await prisma.leaseTenant.findFirstOrThrow({ where: { leaseId: ids.leaseId } })).tenantId;
  const createBody = async () => ({
    tenantId: await tenantId(), unitId: ids.unitId, leaseId: ids.leaseId, includeRent: true, rentAmount: 100, rentPeriod: "MONTHLY",
    dueDate: "2025-03-05", periodStartDate: "2025-03-01", periodEndDate: "2025-03-31", utilities: [{ type: "WATER", currentReading: 10 }],
  });

  it("F1: two single invoice creates at once for the same Unit, type and period: one Invoice and one charge; the other is the 409 overlap refusal", async () => {
    // Utility-only, so the rent-period check (findExistingInvoiceForPeriod, outside the
    // transaction) cannot answer first: the race is on the charge alone.
    const body = { ...(await createBody()), includeRent: false, rentAmount: undefined };
    gate.holdFor = 2;
    const results = await Promise.all([call("createInvoice", body), call("createInvoice", body)]);
    expect(gate.arrived).toBe(2); // both passed the overlap check before either wrote
    console.log(`M14 F1 race: ${JSON.stringify(results.map((r) => [r.status, r.json.error ?? "created"]))}`);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.json).toMatchObject({ success: false, error: "This unit already has a water charge for that period" });
    const all = await charges();
    expect(all).toHaveLength(1);
    const inv = await invoices();
    expect(inv).toHaveLength(1);
    expect(inv[0]).toMatchObject({ totalAmount: 15, waterAmount: 15, isUtilityOnly: true, id: all[0].invoiceId });
  });

  it("F2: a period change whose charge update meets the index (a competitor committed after its overlap check) is the 409 overlap refusal; the Invoice and its charge are unchanged", async () => {
    const made = await call("createInvoice", await createBody());
    expect(made.status).toBe(201);
    const [invoiceBefore] = await invoices();
    const [chargeBefore] = await charges();
    const competitor = { companyId: ids.companyId, unitId: ids.unitId, leaseId: ids.leaseId, tenantId: await tenantId(), type: "WATER" as const, periodStart: day(2025, 4, 1), periodEnd: day(2025, 4, 30), amount: 9 };
    gate.onArrive = async () => {
      await prisma.utilityCharge.create({ data: competitor });
    };
    const out = await call("updateInvoice", { notes: "moved", utilityPeriods: [{ type: "WATER", periodStart: "2025-04-01", periodEnd: "2025-04-30" }] }, { invoiceId: invoiceBefore.id });
    expect(out.status).toBe(409);
    expect(out.json).toMatchObject({ success: false, error: "This unit already has a water charge for that period" });
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceBefore.id } })).toEqual(invoiceBefore);
    expect(await prisma.utilityCharge.findUniqueOrThrow({ where: { id: chargeBefore.id } })).toEqual(chargeBefore);
  });
});
